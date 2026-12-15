import { Logger } from '@nestjs/common';
import type { KeyValues, Message } from '@area/contracts';
import type { Db, DbTransaction } from '@area/db';
import { CORE_QUEUES, enqueue, MessageFailure } from '@area/messaging';
import { triggerCursors, triggerEvents } from '@area/messaging/tables';
import { eq, lt } from 'drizzle-orm';

type Tick = Message<'poll.tick.v1'>['payload'];

/** Events one tick may emit by default; the rest come on the next ticks (ADR-0025). */
export const DEFAULT_MAX_EVENTS_PER_POLL = 50;
/** Dedup keys older than this are pruned: the cursor has long moved past them. */
export const EVENT_KEY_RETENTION_MS = 30 * 24 * 3_600_000;
const PRUNE_EVERY_MS = 3_600_000;
const MAX_KEY_LENGTH = 500;

/** One occurrence an Action found. */
export interface PolledEvent {
  /**
   * Identifies the occurrence for good (ADR-0025): the object's immutable id for an Action about
   * a created object (a GitHub issue `id`, not its number), the id plus its version or
   * `updated_at` for an Action about a change, or the provider's event id when there is one.
   */
  readonly key: string;
  /** The keys the trigger publishes to later nodes. */
  readonly data: KeyValues;
}

export interface PollContext {
  readonly triggerId: string;
  readonly userId: string;
  readonly params: KeyValues;
  /** Nothing created before it may be emitted: the Action filters on it. */
  readonly enabledAt: Date;
  /** What the previous poll returned; null on the first poll and after a reset. */
  readonly cursor: unknown;
  /** The user's access token, for a service with `auth: oauth2`. Use it, never store it. */
  readonly accessToken: string | undefined;
  /** Return at most this many events, the oldest first. */
  readonly maxEvents: number;
}

export interface PollResult {
  /** New occurrences, oldest first, at most `maxEvents`. Already-emitted keys are dropped. */
  readonly events: readonly PolledEvent[];
  /** Where the next poll starts: just after the last event returned. Any JSON value. */
  readonly cursor: unknown;
}

/** Polls one trigger of an Action from its cursor; throws on failure (see `PollError`). */
export type PollFunction = (context: PollContext) => Promise<PollResult>;

/**
 * A failure an Action reports itself. `retryAfterMs` (HTTP 429 `Retry-After`) skips the ticks
 * until then. An error with `status: 401` reports the token as rejected (#307).
 */
export class PollError extends Error {
  readonly status: number | undefined;
  readonly retryAfterMs: number | undefined;

  constructor(
    readonly code: string,
    message: string,
    options: { status?: number; retryAfterMs?: number } = {},
  ) {
    super(message);
    this.name = 'PollError';
    this.status = options.status;
    this.retryAfterMs = options.retryAfterMs;
  }
}

/** What a tick ended as; logged, never retried (ADR-0025). */
export type PollOutcome =
  | { readonly status: 'polled'; readonly emitted: number }
  /** Past `expiresAt`, or enabled before the trigger's current `enabledAt`. */
  | { readonly status: 'stale' }
  /** Another poll of this trigger is running. */
  | { readonly status: 'busy' }
  /** The provider asked to wait (`Retry-After`). */
  | { readonly status: 'waiting' }
  | { readonly status: 'unknown_action' }
  /** No token: the user never connected the service, or must reconnect it. */
  | { readonly status: 'no_token'; readonly code: string }
  | { readonly status: 'failed'; readonly code: string };

export interface PollTickOptions {
  /** The Action's poll function, or undefined when this connector does not offer it. */
  readonly poll: PollFunction | undefined;
  /** Asks for the user's token; pass it when the service has `auth: oauth2`. */
  readonly tokens?: {
    forUser(userId: string): Promise<string>;
    reportRejected(userId: string): Promise<void>;
  };
  readonly maxEvents?: number;
  readonly now?: () => Date;
}

const logger = new Logger('Poll');
let lastPrune = 0;

/**
 * Polls one trigger for a `poll.tick.v1` (ADR-0025), and emits each new occurrence once:
 *
 * - a tick past `expiresAt`, or older than the trigger's current `enabledAt`, is dropped;
 * - the trigger's cursor row is locked with `SKIP LOCKED`: a second tick for a trigger being
 *   polled is dropped, so polls never race on the cursor;
 * - a newer `enabledAt` resets the cursor, so the Action starts again from `enabledAt`;
 * - one transaction inserts the dedup keys (`ON CONFLICT DO NOTHING`), writes an
 *   `event.detected` to the outbox for each new key, and stores the next cursor;
 * - a failed poll leaves the cursor unchanged. A 401 reports the token as rejected, a 429 with
 *   `retryAfterMs` skips the ticks until then. A revoked or missing connection is skipped
 *   without calling the API.
 *
 * Never throws: the tick is acked in every case, never retried nor dead-lettered, and the next
 * tick is the retry.
 */
export async function handlePollTick(
  db: Db,
  tick: Tick,
  options: PollTickOptions,
): Promise<PollOutcome> {
  const now = (options.now ?? (() => new Date()))();
  try {
    const outcome = await pollOnce(db, tick, options, now);
    if (outcome.status === 'failed' || outcome.status === 'unknown_action') {
      logger.warn(
        `${tick.action} ${tick.triggerId}: ${outcome.status} ${'code' in outcome ? outcome.code : ''}`,
      );
    }
    await prune(db, now);
    return outcome;
  } catch (error) {
    // The database is down or the outbox refused a message: the next tick tries again.
    logger.warn(`${tick.action} ${tick.triggerId}: ${(error as Error).message}`);
    return { status: 'failed', code: 'unexpected' };
  }
}

async function pollOnce(
  db: Db,
  tick: Tick,
  options: PollTickOptions,
  now: Date,
): Promise<PollOutcome> {
  if (new Date(tick.expiresAt) <= now) return { status: 'stale' };
  const poll = options.poll;
  if (!poll) return { status: 'unknown_action' };
  const enabledAt = new Date(tick.enabledAt);
  const maxEvents = options.maxEvents ?? DEFAULT_MAX_EVENTS_PER_POLL;

  await db
    .insert(triggerCursors)
    .values({ triggerId: tick.triggerId, enabledAt })
    .onConflictDoNothing();

  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(triggerCursors)
      .where(eq(triggerCursors.triggerId, tick.triggerId))
      .for('update', { skipLocked: true });
    if (!row) return { status: 'busy' };
    if (enabledAt < row.enabledAt) return { status: 'stale' };
    const reset = enabledAt > row.enabledAt;
    if (reset) {
      await tx
        .update(triggerCursors)
        .set({ enabledAt, cursor: null, retryAfter: null, updatedAt: now })
        .where(eq(triggerCursors.triggerId, tick.triggerId));
    } else if (row.retryAfter && row.retryAfter > now) {
      return { status: 'waiting' };
    }

    let accessToken: string | undefined;
    if (options.tokens) {
      try {
        accessToken = await options.tokens.forUser(tick.userId);
      } catch (error) {
        const failure = MessageFailure.from(error);
        return failure.retryable
          ? { status: 'failed', code: failure.code }
          : { status: 'no_token', code: failure.code };
      }
    }

    let result: PollResult;
    try {
      result = await poll({
        triggerId: tick.triggerId,
        userId: tick.userId,
        params: tick.params,
        enabledAt,
        cursor: reset ? null : row.cursor,
        accessToken,
        maxEvents,
      });
    } catch (error) {
      return failed(tx, tick, options, error, now);
    }

    const problem = invalid(result, maxEvents);
    if (problem) return { status: 'failed', code: problem };

    const emitted = await emit(tx, tick.triggerId, result.events, now);
    await tx
      .update(triggerCursors)
      .set({ cursor: result.cursor ?? null, retryAfter: null, updatedAt: now })
      .where(eq(triggerCursors.triggerId, tick.triggerId));
    return { status: 'polled', emitted };
  });
}

/** Keeps the cursor, and records why: a rejected token, or how long the provider wants a pause. */
async function failed(
  tx: DbTransaction,
  tick: Tick,
  options: PollTickOptions,
  error: unknown,
  now: Date,
): Promise<PollOutcome> {
  const e = error as {
    status?: number;
    statusCode?: number;
    retryAfterMs?: number;
    code?: unknown;
  };
  const status = e?.status ?? e?.statusCode;
  if (status === 401) {
    await options.tokens?.reportRejected(tick.userId);
    return { status: 'no_token', code: 'token_rejected' };
  }
  if (typeof e?.retryAfterMs === 'number' && e.retryAfterMs > 0) {
    await tx
      .update(triggerCursors)
      .set({ retryAfter: new Date(now.getTime() + e.retryAfterMs), updatedAt: now })
      .where(eq(triggerCursors.triggerId, tick.triggerId));
  }
  const code =
    error instanceof PollError
      ? error.code
      : status === 429
        ? 'rate_limited'
        : typeof status === 'number'
          ? `http_${status}`
          : 'poll_failed';
  return { status: 'failed', code };
}

/** Why a poll result cannot be stored, or undefined. Nothing of it is kept then. */
function invalid(result: PollResult, maxEvents: number): string | undefined {
  if (!result || !Array.isArray(result.events)) return 'invalid_result';
  if (result.events.length > maxEvents) return 'too_many_events';
  for (const event of result.events) {
    if (typeof event?.key !== 'string' || event.key.length === 0) return 'invalid_event_key';
    if (event.key.length > MAX_KEY_LENGTH) return 'invalid_event_key';
  }
  return undefined;
}

/** Inserts the keys and enqueues an `event.detected` for each new one, in the Action's order. */
async function emit(
  tx: DbTransaction,
  triggerId: string,
  events: readonly PolledEvent[],
  now: Date,
): Promise<number> {
  if (events.length === 0) return 0;
  const keys = [...new Set(events.map((event) => event.key))];
  const inserted = await tx
    .insert(triggerEvents)
    .values(keys.map((eventKey) => ({ triggerId, eventKey, createdAt: now })))
    .onConflictDoNothing()
    .returning({ eventKey: triggerEvents.eventKey });
  const fresh = new Set(inserted.map((row) => row.eventKey));
  let emitted = 0;
  for (const event of events) {
    // A key repeated within one poll is emitted once, the first time.
    if (!fresh.delete(event.key)) continue;
    await enqueue(tx, CORE_QUEUES.engine, {
      id: crypto.randomUUID(),
      type: 'event.detected',
      version: 1,
      occurredAt: now.toISOString(),
      payload: { triggerId, eventKey: event.key, data: event.data },
    });
    emitted++;
  }
  return emitted;
}

/** Deletes dedup keys past the retention, at most once an hour per process. */
async function prune(db: Db, now: Date): Promise<void> {
  if (now.getTime() - lastPrune < PRUNE_EVERY_MS) return;
  lastPrune = now.getTime();
  await pruneTriggerEvents(db, now);
}

/** Deletes the dedup keys older than `EVENT_KEY_RETENTION_MS`; returns how many. */
export async function pruneTriggerEvents(db: Db, now = new Date()): Promise<number> {
  const deleted = await db
    .delete(triggerEvents)
    .where(lt(triggerEvents.createdAt, new Date(now.getTime() - EVENT_KEY_RETENTION_MS)))
    .returning({ eventKey: triggerEvents.eventKey });
  return deleted.length;
}
