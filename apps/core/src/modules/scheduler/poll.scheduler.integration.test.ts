// The poll sweep (ADR-0025, #303) against a real PostgreSQL with the committed scheduler
// migrations. Workflows, catalog and broker are stand-ins the tests drive.
import { fileURLToPath } from 'node:url';
import type { Message } from '@area/contracts';
import { type Db, runMigrations } from '@area/db';
import type { MessagingClient } from '@area/messaging';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import type { CatalogReader, CatalogService } from '#modules/catalog/catalog.reader.ts';
import type { EnabledTrigger, WorkflowReader } from '#modules/workflow/workflow.reader.ts';
import { PollScheduler } from './poll.scheduler.ts';
import { pollSchedule } from './scheduler.schema.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
const T0 = new Date('2026-12-15T10:00:00.000Z');
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);

let pg: StartedPostgreSqlContainer;
let db: Db & { $client: { end(): Promise<void> } };

// --- Stand-ins --------------------------------------------------------------------------------

let enabled: EnabledTrigger[] = [];
const workflows = { enabledTriggers: async () => enabled } as unknown as WorkflowReader;

let githubAvailable = true;
const service = (name: string, available: boolean, interval?: number): CatalogService =>
  ({
    manifest: {
      name,
      actions: [
        {
          id: `${name}.issue_opened`,
          ...(interval !== undefined && { pollIntervalSeconds: interval }),
        },
      ],
      reactions: [],
    },
    available,
  }) as unknown as CatalogService;
const catalog = {
  services: async () => [service('github', githubAvailable, 120), service('discord', true)],
} as unknown as CatalogReader;

let sent: { queue: string; message: Message<'poll.tick.v1'> }[] = [];
let brokerDown = false;
const messaging = {
  publish: async (queue: string, message: Message<'poll.tick.v1'>) => {
    if (brokerDown) throw new Error('broker down');
    sent.push({ queue, message });
  },
} as unknown as MessagingClient;

const trigger = (action = 'github.issue_opened', enabledAt = T0): EnabledTrigger => {
  const id = crypto.randomUUID();
  return {
    triggerId: id,
    workflowId: id,
    userId: crypto.randomUUID(),
    action,
    params: { repo: 'acme/app' },
    enabledAt,
  };
};

const scheduler = () => new PollScheduler(db, workflows, catalog, messaging);
const noJitter = () => 0;
const rowOf = async (triggerId: string) =>
  (await db.select().from(pollSchedule).where(eq(pollSchedule.triggerId, triggerId)))[0];
const ticksFor = (triggerId: string) =>
  sent.filter((s) => s.message.payload.triggerId === triggerId);

beforeAll(async () => {
  pg = await new PostgreSqlContainer(IMAGE).start();
  await runMigrations(
    [
      {
        name: 'scheduler',
        envPrefix: 'SCHEDULER',
        migrationsFolder: fileURLToPath(new URL('./db/migrations', import.meta.url)),
      },
    ],
    { env: { SCHEDULER_MIGRATION_DATABASE_URL: pg.getConnectionUri() }, log: () => {} },
  );
  db = drizzle({ connection: pg.getConnectionUri() }) as typeof db;
});

afterAll(async () => {
  await db?.$client.end();
  await pg?.stop();
});

beforeEach(async () => {
  await db.delete(pollSchedule);
  enabled = [];
  sent = [];
  githubAvailable = true;
  brokerDown = false;
});

// --- Tests ------------------------------------------------------------------------------------

test('an enabled trigger is ticked at once, on its connector queue, with every field', async () => {
  const t = trigger();
  enabled = [t];
  expect(await scheduler().sweep(T0, noJitter)).toEqual({ published: 1, skipped: 0 });
  expect(sent).toHaveLength(1);
  expect(sent[0]!.queue).toBe('connector.github');
  expect(sent[0]!.message).toMatchObject({
    type: 'poll.tick',
    version: 1,
    payload: {
      triggerId: t.triggerId,
      userId: t.userId,
      action: 'github.issue_opened',
      params: { repo: 'acme/app' },
      enabledAt: T0.toISOString(),
      // The manifest's 120 s: the next tick replaces this one.
      expiresAt: at(120).toISOString(),
    },
  });
  expect((await rowOf(t.triggerId))!.nextPollAt).toEqual(at(120));
});

test('a trigger is ticked once per interval, not on every sweep', async () => {
  const t = trigger();
  enabled = [t];
  const s = scheduler();
  await s.sweep(T0, noJitter);
  await s.sweep(at(5), noJitter);
  await s.sweep(at(119), noJitter);
  expect(ticksFor(t.triggerId)).toHaveLength(1);
  await s.sweep(at(120), noJitter);
  expect(ticksFor(t.triggerId)).toHaveLength(2);
});

test('an Action without an interval is polled every 60 s', async () => {
  const t = trigger('discord.issue_opened');
  enabled = [t];
  await scheduler().sweep(T0, noJitter);
  expect((await rowOf(t.triggerId))!.nextPollAt).toEqual(at(60));
});

test('a disabled trigger loses its row and gets no further tick', async () => {
  const t = trigger();
  enabled = [t];
  const s = scheduler();
  await s.sweep(T0, noJitter);
  enabled = [];
  await s.sweep(at(120), noJitter);
  expect(await rowOf(t.triggerId)).toBeUndefined();
  expect(ticksFor(t.triggerId)).toHaveLength(1);
});

test('a newer enabledAt (re-enabled or trigger changed) is ticked at once and carried', async () => {
  const t = trigger();
  enabled = [t];
  const s = scheduler();
  await s.sweep(T0, noJitter);
  enabled = [{ ...t, enabledAt: at(30) }];
  await s.sweep(at(30), noJitter);
  const ticks = ticksFor(t.triggerId);
  expect(ticks).toHaveLength(2);
  expect(ticks[1]!.message.payload.enabledAt).toBe(at(30).toISOString());
});

test('after a long outage an overdue trigger gets exactly one tick', async () => {
  const t = trigger();
  enabled = [t];
  await scheduler().sweep(T0, noJitter);
  // Core restarts an hour later: thirty intervals were missed.
  const restarted = scheduler();
  await restarted.sweep(at(3600), noJitter);
  await restarted.sweep(at(3605), noJitter);
  expect(ticksFor(t.triggerId)).toHaveLength(2);
  expect((await rowOf(t.triggerId))!.nextPollAt).toEqual(at(3720));
});

test('the jitter delays the next poll by at most 10% of the interval', async () => {
  const t = trigger();
  enabled = [t];
  await scheduler().sweep(T0, () => 0.999);
  const next = (await rowOf(t.triggerId))!.nextPollAt.getTime();
  expect(next).toBeGreaterThan(at(120).getTime());
  expect(next).toBeLessThanOrEqual(at(132).getTime());
});

test('a trigger of an unavailable connector gets no tick, and is ticked once it is back', async () => {
  const t = trigger();
  enabled = [t];
  githubAvailable = false;
  const s = scheduler();
  expect(await s.sweep(T0, noJitter)).toEqual({ published: 0, skipped: 1 });
  githubAvailable = true;
  await s.sweep(at(120), noJitter);
  expect(ticksFor(t.triggerId)).toHaveLength(1);
});

test('an Action the catalog does not know gets no tick', async () => {
  enabled = [trigger('github.removed_action')];
  expect(await scheduler().sweep(T0, noJitter)).toEqual({ published: 0, skipped: 1 });
});

test('a failed publish leaves the trigger due for the next sweep', async () => {
  const t = trigger();
  enabled = [t];
  brokerDown = true;
  await expect(scheduler().sweep(T0, noJitter)).rejects.toThrow(/broker down/);
  expect((await rowOf(t.triggerId))!.nextPollAt).toEqual(T0);
  brokerDown = false;
  await scheduler().sweep(at(5), noJitter);
  expect(ticksFor(t.triggerId)).toHaveLength(1);
});

test('two replicas sweeping at once publish one tick per trigger', async () => {
  enabled = Array.from({ length: 20 }, () => trigger());
  await Promise.all([scheduler().sweep(T0, noJitter), scheduler().sweep(T0, noJitter)]);
  for (const t of enabled) expect(ticksFor(t.triggerId)).toHaveLength(1);
});

test('run() never throws, so a failing sweep cannot crash core', async () => {
  enabled = [trigger()];
  brokerDown = true;
  await expect(scheduler().run()).resolves.toBeUndefined();
});
