import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { type Message, pollIntervalSeconds } from '@area/contracts';
import { type Db, InjectDb } from '@area/db';
import { connectorQueue, MessagingClient } from '@area/messaging';
import { asc, eq, lte, notInArray, sql } from 'drizzle-orm';
import { CatalogReader } from '#modules/catalog/catalog.reader.ts';
import { type EnabledTrigger, WorkflowReader } from '#modules/workflow/workflow.reader.ts';
import { pollSchedule } from './scheduler.schema.ts';

export const POLL_SWEEP_JOB = 'poll-sweep';
/** How often the sweep looks for due triggers. Far below the 30 s minimum interval. */
export const POLL_SWEEP_INTERVAL_MS = 5_000;
/** Due rows claimed per sweep; the rest wait for the next one. */
const BATCH_SIZE = 500;
/** Jitter added to each next poll: up to 10% of the interval, at most this much. */
const MAX_JITTER_MS = 10_000;

export interface SweepResult {
  /** Ticks published. */
  readonly published: number;
  /** Due triggers left unpolled: their connector or Action is not available. */
  readonly skipped: number;
}

/**
 * Publishes the poll ticks (ADR-0025). Each sweep:
 *
 * 1. reconciles `poll_schedule` with the enabled triggers `workflow` exposes: a new trigger is
 *    due at once, a disabled or deleted one loses its row, and a newer `enabledAt` (re-enabled,
 *    or its trigger changed) is copied over and polled at once;
 * 2. claims due rows with `FOR UPDATE SKIP LOCKED`, so replicas of core share the work, and
 *    publishes **one** tick per row however late it is, then sets
 *    `next_poll_at = now + interval + jitter`.
 *
 * A trigger whose connector the catalog marks unavailable gets no tick, so ticks do not pile up
 * in a queue nobody consumes. The schedule lives in PostgreSQL: a restart loses nothing.
 */
@Injectable()
export class PollScheduler {
  private readonly logger = new Logger(PollScheduler.name);
  private running = false;

  constructor(
    @InjectDb('scheduler') private readonly db: Db,
    private readonly workflows: WorkflowReader,
    private readonly catalog: CatalogReader,
    private readonly messaging: MessagingClient,
  ) {}

  @Interval(POLL_SWEEP_JOB, POLL_SWEEP_INTERVAL_MS)
  async run(): Promise<void> {
    // A slow sweep (broker down, many rows) is not overlapped by the next one.
    if (this.running) return;
    this.running = true;
    try {
      await this.sweep();
    } catch (error) {
      // The rows stay due and the next sweep tries again; a failure must not crash the process.
      this.logger.warn(`poll sweep failed: ${(error as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  /** One sweep at `now`. `random` draws the jitter, in [0, 1). */
  async sweep(now = new Date(), random: () => number = Math.random): Promise<SweepResult> {
    const triggers = await this.workflows.enabledTriggers();
    await this.reconcile(triggers, now);
    const byId = new Map(triggers.map((trigger) => [trigger.triggerId, trigger]));

    const services = await this.catalog.services(now);
    const available = new Set(services.filter((s) => s.available).map((s) => s.manifest.name));
    const actions = new Map(
      services.flatMap((s) => s.manifest.actions.map((action) => [action.id, action] as const)),
    );

    return this.db.transaction(async (tx) => {
      const due = await tx
        .select({ triggerId: pollSchedule.triggerId })
        .from(pollSchedule)
        .where(lte(pollSchedule.nextPollAt, now))
        .orderBy(asc(pollSchedule.nextPollAt))
        .limit(BATCH_SIZE)
        .for('update', { skipLocked: true });
      let published = 0;
      let skipped = 0;
      for (const { triggerId } of due) {
        const trigger = byId.get(triggerId);
        // Reconciled away by another replica since this sweep read the triggers.
        if (!trigger) continue;
        const action = actions.get(trigger.action);
        const service = trigger.action.split('.')[0]!;
        const intervalMs = pollIntervalSeconds(action ?? {}) * 1000;
        let nextPollAt = new Date(now.getTime() + intervalMs);
        if (action && available.has(service)) {
          // A failed publish rolls the batch back: the rows stay due for the next sweep, and a
          // tick already sent is harmless (the connector locks and dedups, ADR-0025).
          await this.messaging.publish(connectorQueue(service), tick(trigger, now, intervalMs));
          nextPollAt = new Date(nextPollAt.getTime() + jitter(intervalMs, random));
          published++;
        } else {
          skipped++;
        }
        await tx
          .update(pollSchedule)
          .set({ nextPollAt })
          .where(eq(pollSchedule.triggerId, triggerId));
      }
      return { published, skipped };
    });
  }

  private async reconcile(triggers: readonly EnabledTrigger[], now: Date): Promise<void> {
    await this.db.transaction(async (tx) => {
      const ids = triggers.map((trigger) => trigger.triggerId);
      await tx
        .delete(pollSchedule)
        .where(ids.length > 0 ? notInArray(pollSchedule.triggerId, ids) : undefined);
      if (triggers.length === 0) return;
      await tx
        .insert(pollSchedule)
        .values(
          triggers.map((trigger) => ({
            triggerId: trigger.triggerId,
            enabledAt: trigger.enabledAt,
            nextPollAt: now,
          })),
        )
        .onConflictDoUpdate({
          target: pollSchedule.triggerId,
          set: { enabledAt: sql`excluded.enabled_at`, nextPollAt: sql`excluded.next_poll_at` },
          // Only a new enabledAt moves the row: the others keep their next poll.
          setWhere: sql`${pollSchedule.enabledAt} IS DISTINCT FROM excluded.enabled_at`,
        });
    });
  }
}

const jitter = (intervalMs: number, random: () => number) =>
  Math.floor(random() * Math.min(intervalMs * 0.1, MAX_JITTER_MS));

function tick(trigger: EnabledTrigger, now: Date, intervalMs: number): Message<'poll.tick.v1'> {
  return {
    id: crypto.randomUUID(),
    type: 'poll.tick',
    version: 1,
    occurredAt: now.toISOString(),
    payload: {
      triggerId: trigger.triggerId,
      userId: trigger.userId,
      action: trigger.action,
      params: trigger.params,
      enabledAt: trigger.enabledAt.toISOString(),
      // The next tick is published about one interval from now and replaces this one.
      expiresAt: new Date(now.getTime() + intervalMs).toISOString(),
    },
  };
}
