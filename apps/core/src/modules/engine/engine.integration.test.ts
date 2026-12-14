// Against a real PostgreSQL (Testcontainers) with the committed engine migrations.
import { fileURLToPath } from 'node:url';
import { type WorkflowGraph, workflowGraph } from '@area/contracts';
import { type Db, runMigrations } from '@area/db';
import type { ConfigService } from '@area/config';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { EngineRepository } from './engine.repository.ts';
import { nodeResults, nodeTries, runAttempts, workflowVersions } from './engine.schema.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
const MAX = 1_024;
const user = '00000000-0000-4000-8000-00000000000a';
const graph: WorkflowGraph = workflowGraph.parse({
  nextNodeId: 2,
  nodes: {
    trigger: { kind: 'trigger', ref: 'github.issue_opened', params: {}, next: 'node_1' },
    node_1: { kind: 'reaction', ref: 'discord.send_message', params: {}, next: null },
  },
});

let pg: StartedPostgreSqlContainer;
let db: Db & { $client: { end(): Promise<void> } };
let repo: EngineRepository;

let n = 0;
const start = async (version = 1, workflowId = crypto.randomUUID(), trigger: unknown = {}) => {
  const run = await repo.createRun({
    workflowId,
    version,
    userId: user,
    graph,
    eventKey: `event-${++n}`,
    trigger,
  });
  return { ...run, workflowId };
};
const result = async (runId: string, nodeId = 'node_1') =>
  (await db.select().from(nodeResults).where(eq(nodeResults.nodeId, nodeId))).find(
    (row) => row.runId === runId,
  )!;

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
  repo = new EngineRepository(db, { getOrThrow: () => MAX } as unknown as ConfigService);
});

afterAll(async () => {
  await db?.$client.end();
  await pg?.stop();
});

describe('workflow versions', () => {
  test('a version is written once, by the first run, and never changed', async () => {
    const first = await start(1);
    await repo.ensureVersion(first.workflowId, 1, { ...graph, nextNodeId: 99 });
    await start(1, first.workflowId);
    const rows = await db
      .select()
      .from(workflowVersions)
      .where(eq(workflowVersions.workflowId, first.workflowId));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.graph).toEqual(graph);
  });

  test('a new version gets its own row', async () => {
    const { workflowId } = await start(1);
    await start(2, workflowId);
    const rows = await db
      .select()
      .from(workflowVersions)
      .where(eq(workflowVersions.workflowId, workflowId));
    expect(rows.map((r) => r.version).sort()).toEqual([1, 2]);
  });
});

describe('runs', () => {
  test('starts at attempt 1 with its attempt row', async () => {
    const { id, created } = await start();
    expect(created).toBe(true);
    const attempts = await db.select().from(runAttempts).where(eq(runAttempts.runId, id));
    expect(attempts).toMatchObject([{ attempt: 1, status: 'running' }]);
  });

  test('the same event never starts two runs', async () => {
    const input = {
      workflowId: crypto.randomUUID(),
      version: 1,
      userId: user,
      graph,
      eventKey: 'same',
      trigger: {},
    };
    const first = await repo.createRun(input);
    const again = await repo.createRun(input);
    expect(again).toEqual({ id: first.id, created: false });
  });
});

describe('writeNodeResult', () => {
  test('a value above the cap is stored truncated, with its size', async () => {
    const { id } = await start();
    const output = { text: 'x'.repeat(MAX * 2) };
    await repo.writeNodeResult({
      runId: id,
      attempt: 1,
      nodeId: 'node_1',
      status: 'succeeded',
      output,
    });
    const { output: stored } = await result(id);
    expect(stored).toEqual({ truncated: true, sizeBytes: JSON.stringify(output).length });
  });

  test('a small value is stored whole, and an oversized one leaves the others alone', async () => {
    const { id } = await start();
    await repo.writeNodeResult({
      runId: id,
      attempt: 1,
      nodeId: 'node_1',
      status: 'succeeded',
      input: { title: 'hi' },
      output: 'y'.repeat(MAX * 2),
    });
    const row = await result(id);
    expect(row.input).toEqual({ value: { title: 'hi' }, truncated: false, sizeBytes: 14 });
    expect(row.output).toMatchObject({ truncated: true });
  });

  test('a secret is never stored: denylist at any depth and sensitive keys', async () => {
    const { id } = await start(1, undefined, { access_token: 'ghs_secret', ok: 1 });
    await repo.writeNodeResult({
      runId: id,
      attempt: 1,
      nodeId: 'node_1',
      status: 'succeeded',
      input: { list: [{ Authorization: 'Bearer abc' }], iban: 'FR76', title: 'hi' },
      sensitive: new Set(['iban']),
    });
    const row = await result(id);
    expect(row.input?.value).toEqual({
      list: [{ Authorization: '[redacted]' }],
      iban: '[redacted]',
      title: 'hi',
    });
    const [run] = await db
      .execute<{ trigger: unknown }>(`select trigger from runs where id = '${id}'`)
      .then((r) => r.rows);
    expect(run!.trigger).toMatchObject({ value: { access_token: '[redacted]', ok: 1 } });
    expect(JSON.stringify([row, run])).not.toContain('ghs_secret');
  });

  test('a node that has ended is not rewritten', async () => {
    const { id } = await start();
    const node = { runId: id, attempt: 1, nodeId: 'node_1' };
    expect(await repo.writeNodeResult({ ...node, status: 'pending' })).toBe('written');
    expect(await repo.writeNodeResult({ ...node, status: 'running' })).toBe('written');
    expect(await repo.writeNodeResult({ ...node, status: 'succeeded', output: 1 })).toBe('written');
    expect(await repo.writeNodeResult({ ...node, status: 'failed' })).toBe('ignored');
    expect(await result(id)).toMatchObject({ status: 'succeeded' });
  });

  test('a redelivered try is recorded once', async () => {
    const { id } = await start();
    await repo.writeNodeResult({ runId: id, attempt: 1, nodeId: 'node_1', status: 'running' });
    const attempt = {
      runId: id,
      attempt: 1,
      nodeId: 'node_1',
      try: 1,
      startedAt: new Date(),
      durationMs: 5,
      errorCode: null,
      delayMs: 100,
    };
    await repo.writeTry(attempt);
    await repo.writeTry(attempt);
    expect(await db.select().from(nodeTries).where(eq(nodeTries.runId, id))).toHaveLength(1);
  });
});
