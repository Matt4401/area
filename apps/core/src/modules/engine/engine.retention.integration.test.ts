// Against a real PostgreSQL (Testcontainers) with the committed engine migrations.
import { fileURLToPath } from 'node:url';
import { workflowGraph } from '@area/contracts';
import type { ConfigService } from '@area/config';
import { type Db, runMigrations } from '@area/db';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { EngineRepository } from './engine.repository.ts';
import { EngineRetention } from './engine.retention.ts';
import { nodeResults, runAttempts, runs, workflowVersions } from './engine.schema.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
const DAY = 86_400_000;
const user = '00000000-0000-4000-8000-00000000000a';
const graph = workflowGraph.parse({
  nextNodeId: 1,
  nodes: { trigger: { kind: 'trigger', ref: 'github.issue_opened', params: {}, next: null } },
});
const config = {
  getOrThrow: (key: string) => ({ RUN_PAYLOAD_RETENTION_DAYS: 14, RUN_RETENTION_DAYS: 90 })[key],
};

let pg: StartedPostgreSqlContainer;
let db: Db & { $client: { end(): Promise<void> } };
let retention: EngineRetention;
let n = 0;

/** A run that ended `ageDays` ago, with one node result holding a payload. */
const seed = async (version: number, ageDays: number | null, workflowId = crypto.randomUUID()) => {
  await db.insert(workflowVersions).values({ workflowId, version, graph }).onConflictDoNothing();
  const finishedAt = ageDays === null ? null : new Date(Date.now() - ageDays * DAY);
  const [run] = await db
    .insert(runs)
    .values({
      workflowId,
      version,
      userId: user,
      eventKey: `e${++n}`,
      trigger: { value: { a: 1 } } as never,
      finishedAt,
    })
    .returning({ id: runs.id });
  await db.insert(runAttempts).values({ runId: run!.id, attempt: 1, version });
  await db.insert(nodeResults).values({
    runId: run!.id,
    attempt: 1,
    nodeId: 'trigger',
    status: 'succeeded',
    input: { value: 1 } as never,
    output: { value: 2 } as never,
    logs: ['x'],
    error: { code: 'boom' } as never,
  });
  return { runId: run!.id, workflowId };
};
const nodeOf = async (runId: string) =>
  (await db.select().from(nodeResults).where(eq(nodeResults.runId, runId)))[0];
const runOf = async (runId: string) => (await db.select().from(runs).where(eq(runs.id, runId)))[0];

beforeAll(async () => {
  pg = await new PostgreSqlContainer(IMAGE).start();
  await runMigrations(
    [
      {
        name: 'engine',
        envPrefix: 'ENGINE',
        migrationsFolder: fileURLToPath(new URL('./db/migrations', import.meta.url)),
      },
    ],
    { env: { ENGINE_MIGRATION_DATABASE_URL: pg.getConnectionUri() }, log: () => {} },
  );
  db = drizzle({ connection: pg.getConnectionUri() }) as typeof db;
  retention = new EngineRetention(db, config as unknown as ConfigService);
});

afterAll(async () => {
  await db.$client.end();
  await pg.stop();
});

describe('run retention', () => {
  test('purges payloads past 14 days and flags them, keeps status, timings and error', async () => {
    const old = await seed(1, 15);
    const recent = await seed(1, 13);

    await retention.purge();

    const node = (await nodeOf(old.runId))!;
    expect([node.input, node.output, node.logs]).toEqual([null, null, null]);
    expect(node.purgedAt).toBeInstanceOf(Date);
    expect([node.status, node.error]).toEqual(['succeeded', { code: 'boom' }]);
    const run = (await runOf(old.runId))!;
    expect([run.trigger, run.status]).toEqual([null, 'running']);
    expect(run.purgedAt).toBeInstanceOf(Date);
    expect((await nodeOf(recent.runId))!.output).not.toBeNull();
    expect((await runOf(recent.runId))!.trigger).not.toBeNull();
  });

  test('never marks a node that held no payload as purged (#300)', async () => {
    const { runId } = await seed(1, 15);
    await db.insert(nodeResults).values({
      runId,
      attempt: 1,
      nodeId: 'node_1',
      status: 'skipped',
      skippedBy: 'trigger',
    });

    await retention.purge();

    const rows = await db.select().from(nodeResults).where(eq(nodeResults.runId, runId));
    const byId = Object.fromEntries(rows.map((row) => [row.nodeId, row.purgedAt]));
    expect(byId.trigger).toBeInstanceOf(Date);
    expect(byId.node_1).toBeNull();
  });

  test('keeps a version that only a re-run attempt references (#229)', async () => {
    const { runId, workflowId } = await seed(1, 1);
    await db.insert(workflowVersions).values({ workflowId, version: 2, graph });
    await db.insert(runAttempts).values({ runId, attempt: 2, version: 2, mode: 'all' });

    await retention.purge();

    const versions = await db
      .select({ version: workflowVersions.version })
      .from(workflowVersions)
      .where(eq(workflowVersions.workflowId, workflowId));
    expect(versions.map((v) => v.version).sort()).toEqual([1, 2]);
  });

  test('never touches a run that has not ended', async () => {
    const running = await seed(1, null);
    await retention.purge(new Date(Date.now() + 365 * DAY));
    expect((await nodeOf(running.runId))!.output).not.toBeNull();
    expect(await runOf(running.runId)).toBeDefined();
  });

  test('deletes runs past 90 days with their results, and versions no run references', async () => {
    const old = await seed(7, 91);
    const kept = await seed(7, 20, old.workflowId);
    const orphan = await seed(8, 91, old.workflowId);
    const versions = async () =>
      (
        await db
          .select()
          .from(workflowVersions)
          .where(eq(workflowVersions.workflowId, old.workflowId))
      ).map((v) => v.version);

    const counts = await retention.purge();

    expect(counts.runs).toBeGreaterThanOrEqual(2);
    expect(await runOf(old.runId)).toBeUndefined();
    expect(await nodeOf(old.runId)).toBeUndefined();
    expect(await runOf(orphan.runId)).toBeUndefined();
    expect(await runOf(kept.runId)).toBeDefined();
    expect(await versions()).toEqual([7]); // 8 had no run left; 7 is still referenced
  });

  test('is idempotent', async () => {
    await seed(1, 15);
    await retention.purge();
    expect(await retention.purge()).toEqual({ payloads: 0, runs: 0, versions: 0 });
  });

  test('a version a starting run holds is not deleted from under it', async () => {
    const { workflowId } = await seed(1, 91);
    const repo = new EngineRepository(db, { getOrThrow: () => 65_536 } as unknown as ConfigService);
    await retention.purge(); // the run and then its version go
    await db.insert(workflowVersions).values({ workflowId, version: 1, graph });

    let created!: { id: string };
    await db.transaction(async (tx) => {
      created = await repo.createRun(
        { workflowId, version: 1, userId: user, eventKey: `e${++n}`, trigger: {}, graph } as never,
        tx as never,
      );
      // The purge runs while the transaction holds the version: it must skip it, not block or fail.
      await retention.purge();
    });

    expect((await runOf(created.id))?.version).toBe(1);
    expect(
      await db.select().from(workflowVersions).where(eq(workflowVersions.workflowId, workflowId)),
    ).toHaveLength(1);
  });
});
