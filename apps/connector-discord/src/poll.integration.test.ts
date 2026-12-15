// handlePollTick (ADR-0025, #304) against a real PostgreSQL migrated with this connector's own
// migrations. The Action is a stand-in polling an in-memory feed, as a real one polls an API.
import { fileURLToPath } from 'node:url';
import {
  handlePollTick,
  PollError,
  type PollFunction,
  type PollTickOptions,
  pruneTriggerEvents,
} from '@area/connector-kit';
import type { Message } from '@area/contracts';
import type { Db } from '@area/db';
import { MessageFailure } from '@area/messaging';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { outbox, triggerCursors, triggerEvents } from './db/schema.ts';

const migrationsFolder = fileURLToPath(new URL('./db/migrations', import.meta.url));
const T0 = new Date('2026-12-15T10:00:00.000Z');
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);

let pg: StartedPostgreSqlContainer;
let db: Db;

beforeAll(async () => {
  pg = await new PostgreSqlContainer('postgres:18.7-alpine3.24').start();
  db = drizzle({ connection: { connectionString: pg.getConnectionUri(), max: 5 } }) as Db;
  await migrate(db, { migrationsFolder });
}, 120_000);
afterAll(async () => {
  await (db as unknown as { $client: { end(): Promise<void> } }).$client.end();
  await pg.stop();
});

// --- The stand-in Action ----------------------------------------------------------------------

/** Issues in the order the provider created them; `id` is immutable. */
let feed: { id: number; title: string; createdAt: Date }[] = [];
const open = (title: string, createdAt: Date) =>
  feed.push({ id: feed.length + 1, title, createdAt });

/** "Issue opened": items after the cursor (the last id seen), created since `enabledAt`. */
const issueOpened: PollFunction = async ({ cursor, enabledAt, maxEvents }) => {
  const after = typeof cursor === 'number' ? cursor : 0;
  const fresh = feed.filter((item) => item.id > after && item.createdAt >= enabledAt);
  const page = fresh.slice(0, maxEvents);
  return {
    events: page.map((item) => ({ key: `issue:${item.id}`, data: { title: item.title } })),
    cursor: page.at(-1)?.id ?? after,
  };
};

const tick = (
  triggerId: string,
  over: Partial<Message<'poll.tick.v1'>['payload']> = {},
): Message<'poll.tick.v1'>['payload'] => ({
  triggerId,
  userId: crypto.randomUUID(),
  action: 'template.issue_opened',
  params: {},
  enabledAt: T0.toISOString(),
  expiresAt: at(3600).toISOString(),
  ...over,
});

const options = (over: Partial<PollTickOptions> = {}): PollTickOptions => ({
  poll: issueOpened,
  now: () => at(10),
  ...over,
});

const emitted = async (triggerId: string) =>
  (await db.select().from(outbox))
    .map((row) => row.message as Message<'event.detected.v1'>)
    .filter((m) => m.type === 'event.detected' && m.payload.triggerId === triggerId)
    .map((m) => m.payload.eventKey);
const cursorOf = async (triggerId: string) =>
  (await db.select().from(triggerCursors).where(eq(triggerCursors.triggerId, triggerId)))[0];

let id: string;
beforeEach(() => {
  feed = [];
  id = crypto.randomUUID();
});

// --- Tests ------------------------------------------------------------------------------------

describe('handlePollTick', () => {
  test('each new occurrence is emitted once, to the engine, with its data', async () => {
    open('Crash on login', at(1));
    open('Typo', at(2));
    expect(await handlePollTick(db, tick(id), options())).toEqual({ status: 'polled', emitted: 2 });
    const [first] = (await db.select().from(outbox))
      .map((row) => ({ queue: row.queue, message: row.message as Message<'event.detected.v1'> }))
      .filter((row) => row.message.payload.triggerId === id);
    expect(first).toMatchObject({
      queue: 'core.engine',
      message: { payload: { eventKey: 'issue:1', data: { title: 'Crash on login' } } },
    });
    expect((await cursorOf(id))!.cursor).toBe(2);
  });

  test('a replayed poll, even from a reset cursor, creates no new event', async () => {
    open('A', at(1));
    await handlePollTick(db, tick(id), options());
    // The provider returns the same item again, as a rewound cursor would.
    await db.update(triggerCursors).set({ cursor: null }).where(eq(triggerCursors.triggerId, id));
    expect(await handlePollTick(db, tick(id), options())).toEqual({ status: 'polled', emitted: 0 });
    expect(await emitted(id)).toEqual(['issue:1']);
  });

  test('after a restart the cursor and keys are kept', async () => {
    open('A', at(1));
    await handlePollTick(db, tick(id), options());
    // A new process: a new pool on the same database.
    const restarted = drizzle({ connection: pg.getConnectionUri() }) as Db;
    open('B', at(20));
    const poll = vi.fn(issueOpened);
    await handlePollTick(restarted, tick(id), options({ poll, now: () => at(30) }));
    expect(poll.mock.calls[0]![0].cursor).toBe(1);
    expect(await emitted(id)).toEqual(['issue:1', 'issue:2']);
    await (restarted as unknown as { $client: { end(): Promise<void> } }).$client.end();
  });

  test('the first poll starts from enabledAt: nothing created before it fires', async () => {
    open('Old', at(-60));
    open('New', at(1));
    const poll = vi.fn(issueOpened);
    await handlePollTick(db, tick(id), options({ poll }));
    expect(poll.mock.calls[0]![0]).toMatchObject({ cursor: null, enabledAt: T0 });
    expect(await emitted(id)).toEqual(['issue:2']);
  });

  test('a newer enabledAt resets the cursor; the disabled period never fires', async () => {
    open('A', at(1));
    await handlePollTick(db, tick(id), options());
    open('While disabled', at(100));
    open('After re-enable', at(300));
    const enabledAgain = at(200).toISOString();
    await handlePollTick(
      db,
      tick(id, { enabledAt: enabledAgain }),
      options({ now: () => at(301) }),
    );
    expect(await emitted(id)).toEqual(['issue:1', 'issue:3']);
    expect((await cursorOf(id))!.enabledAt).toEqual(at(200));
    // A late tick from before the re-enable is dropped.
    expect(await handlePollTick(db, tick(id), options({ now: () => at(302) }))).toEqual({
      status: 'stale',
    });
  });

  test('an expired tick is dropped unpolled', async () => {
    const poll = vi.fn(issueOpened);
    const late = tick(id, { expiresAt: at(5).toISOString() });
    expect(await handlePollTick(db, late, options({ poll }))).toEqual({ status: 'stale' });
    expect(poll).not.toHaveBeenCalled();
  });

  test('two concurrent ticks for one trigger run one poll', async () => {
    open('A', at(1));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const poll = vi.fn(async (context: Parameters<PollFunction>[0]) => {
      await gate;
      return issueOpened(context);
    });
    const first = handlePollTick(db, tick(id), options({ poll }));
    await vi.waitFor(() => expect(poll).toHaveBeenCalledOnce());
    expect(await handlePollTick(db, tick(id), options({ poll }))).toEqual({ status: 'busy' });
    release();
    expect(await first).toEqual({ status: 'polled', emitted: 1 });
    expect(poll).toHaveBeenCalledOnce();
  });

  test('a burst is emitted at most maxEvents a tick, oldest first, and the next tick goes on', async () => {
    for (let n = 1; n <= 5; n++) open(`#${n}`, at(n));
    await handlePollTick(db, tick(id), options({ maxEvents: 2 }));
    expect(await emitted(id)).toEqual(['issue:1', 'issue:2']);
    await handlePollTick(db, tick(id), options({ maxEvents: 2 }));
    await handlePollTick(db, tick(id), options({ maxEvents: 2 }));
    expect(await emitted(id)).toEqual(['issue:1', 'issue:2', 'issue:3', 'issue:4', 'issue:5']);
  });

  test('a poll returning more than maxEvents stores nothing', async () => {
    const greedy: PollFunction = async () => ({
      events: [1, 2, 3].map((n) => ({ key: `k${n}`, data: {} })),
      cursor: 3,
    });
    expect(await handlePollTick(db, tick(id), options({ poll: greedy, maxEvents: 2 }))).toEqual({
      status: 'failed',
      code: 'too_many_events',
    });
    expect(await emitted(id)).toEqual([]);
    expect((await cursorOf(id))!.cursor).toBeNull();
  });

  test('a failed poll does not advance the cursor, and a 429 waits for Retry-After', async () => {
    open('A', at(1));
    await handlePollTick(db, tick(id), options());
    const limited: PollFunction = async () => {
      throw new PollError('rate_limited', 'GitHub answered 429', {
        status: 429,
        retryAfterMs: 60_000,
      });
    };
    expect(await handlePollTick(db, tick(id), options({ poll: limited }))).toEqual({
      status: 'failed',
      code: 'rate_limited',
    });
    expect((await cursorOf(id))!.cursor).toBe(1);
    open('B', at(20));
    const poll = vi.fn(issueOpened);
    expect(await handlePollTick(db, tick(id), options({ poll, now: () => at(30) }))).toEqual({
      status: 'waiting',
    });
    expect(poll).not.toHaveBeenCalled();
    await handlePollTick(db, tick(id), options({ poll, now: () => at(71) }));
    expect(await emitted(id)).toEqual(['issue:1', 'issue:2']);
  });

  test('a revoked connection is skipped without calling the API', async () => {
    const poll = vi.fn(issueOpened);
    const tokens = {
      forUser: async () => {
        throw new MessageFailure('token_revoked', 'no token: revoked', { retryable: false });
      },
      reportRejected: vi.fn(),
    };
    expect(await handlePollTick(db, tick(id), options({ poll, tokens }))).toEqual({
      status: 'no_token',
      code: 'token_revoked',
    });
    expect(poll).not.toHaveBeenCalled();
  });

  test('a 401 reports the token as rejected and keeps the cursor', async () => {
    const t = tick(id);
    const tokens = { forUser: async () => 'gho_test', reportRejected: vi.fn() };
    const unauthorized: PollFunction = async ({ accessToken }) => {
      expect(accessToken).toBe('gho_test');
      throw Object.assign(new Error('Bad credentials'), { status: 401 });
    };
    expect(await handlePollTick(db, t, options({ poll: unauthorized, tokens }))).toEqual({
      status: 'no_token',
      code: 'token_rejected',
    });
    expect(tokens.reportRejected).toHaveBeenCalledWith(t.userId);
    expect((await cursorOf(id))!.cursor).toBeNull();
  });

  test('an Action this connector does not offer is reported, never thrown', async () => {
    expect(await handlePollTick(db, tick(id), options({ poll: undefined }))).toEqual({
      status: 'unknown_action',
    });
  });

  test('keys older than the retention are pruned, recent ones kept', async () => {
    await db.insert(triggerEvents).values([
      { triggerId: id, eventKey: 'old', createdAt: new Date(Date.now() - 31 * 86_400_000) },
      { triggerId: id, eventKey: 'recent', createdAt: new Date(Date.now() - 86_400_000) },
    ]);
    expect(await pruneTriggerEvents(db)).toBeGreaterThanOrEqual(1);
    const left = await db.select().from(triggerEvents).where(eq(triggerEvents.triggerId, id));
    expect(left.map((row) => row.eventKey)).toEqual(['recent']);
  });
});
