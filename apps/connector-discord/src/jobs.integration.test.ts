// handleReactionJob against a real PostgreSQL migrated with this connector's own migrations.
import { fileURLToPath } from 'node:url';
import { handleReactionJob, ReactionError } from '@area/connector-kit';
import type { Message } from '@area/contracts';
import type { Db } from '@area/db';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { outbox } from './db/schema.ts';

const migrationsFolder = fileURLToPath(new URL('./db/migrations', import.meta.url));
let pg: StartedPostgreSqlContainer;
let db: Db;

beforeAll(async () => {
  pg = await new PostgreSqlContainer('postgres:18.7-alpine3.24').start();
  const raw = drizzle({ connection: { connectionString: pg.getConnectionUri(), max: 5 } });
  db = raw as Db;
  await migrate(db, { migrationsFolder });
}, 120_000);
afterAll(async () => {
  await (db as unknown as { $client: { end(): Promise<void> } }).$client.end();
  await pg.stop();
});

const job = (over: Partial<Message<'reaction.job.v1'>['payload']> = {}) => ({
  runId: crypto.randomUUID(),
  attempt: 1,
  try: 1,
  nodeId: 'node_1',
  userId: 'user_1',
  reaction: 'demo.send',
  params: {},
  ...over,
});
const results = async (runId: string) =>
  (await db.select().from(outbox))
    .map((r) => r.message as Message<'job.result.v1'>)
    .filter((m) => m.payload.runId === runId);

describe('handleReactionJob', () => {
  test('a redelivered completed job sends nothing again and republishes its result', async () => {
    const j = job();
    const run = vi.fn(() => Promise.resolve({ sent: true }));
    await handleReactionJob(db, j, run);
    await handleReactionJob(db, j, run);
    expect(run).toHaveBeenCalledOnce();
    const sent = await results(j.runId);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.id).not.toBe(sent[1]!.id);
    expect(sent.map((m) => m.payload)).toEqual([sent[0]!.payload, sent[0]!.payload]);
  });

  test('a restart during a job runs it no second time and reports interrupted', async () => {
    const j = job();
    // The process died inside `run`: no result was stored, the claim stays.
    const crash = new Promise<never>(() => {});
    void handleReactionJob(db, j, () => crash);
    await vi.waitFor(async () => {
      const { rows } = await (
        db as unknown as { $client: { query(q: string): Promise<{ rows: unknown[] }> } }
      ).$client.query(`select 1 from job_results where run_id = '${j.runId}'`);
      expect(rows).toHaveLength(1);
    });
    const run = vi.fn(() => Promise.resolve({}));
    await handleReactionJob(db, j, run);
    await handleReactionJob(db, j, run);
    expect(run).not.toHaveBeenCalled();
    const sent = await results(j.runId);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.payload).toMatchObject({
      status: 'failed',
      error: { code: 'interrupted', retryable: false },
    });
  });

  test('a new try of the same job runs again', async () => {
    const j = job();
    const run = vi.fn(() => Promise.reject(Object.assign(new Error(), { status: 503 })));
    await handleReactionJob(db, j, run);
    await handleReactionJob(db, { ...j, try: 2 }, run);
    expect(run).toHaveBeenCalledTimes(2);
    expect((await results(j.runId)).map((m) => m.payload)).toMatchObject([
      { try: 1, error: { retryable: true } },
      { try: 2, error: { retryable: true } },
    ]);
  });

  test('5xx and 429 are retryable, 4xx is not', async () => {
    const outcome = async (status: number) => {
      const j = job();
      await handleReactionJob(db, j, () => Promise.reject(Object.assign(new Error(), { status })));
      return (await results(j.runId))[0]!.payload;
    };
    expect(await outcome(500)).toMatchObject({ error: { retryable: true } });
    expect(await outcome(429)).toMatchObject({ error: { retryable: true } });
    expect(await outcome(404)).toMatchObject({ error: { retryable: false } });
  });

  test('a ReactionError keeps its code', async () => {
    const j = job();
    await handleReactionJob(db, j, () => Promise.reject(new ReactionError('bad_channel', 'no')));
    expect((await results(j.runId))[0]!.payload).toMatchObject({
      error: { code: 'bad_channel', retryable: false },
    });
  });
});
