// Against a real PostgreSQL (Testcontainers) with the committed engine migrations.
import { fileURLToPath } from 'node:url';
import { type WorkflowGraph, workflowGraph } from '@area/contracts';
import type { ConfigService } from '@area/config';
import { type Db, runMigrations } from '@area/db';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { WorkflowReader } from '#modules/workflow/workflow.reader.ts';
import { EngineRepository } from './engine.repository.ts';
import { nodeResults, runs } from './engine.schema.ts';
import { EngineService } from './engine.service.ts';
import type { ReactionJob } from './reaction-dispatch.port.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
const user = '00000000-0000-4000-8000-00000000000a';

const graph = (
  then: string | null,
  params: Record<string, unknown> = { text: '{{trigger.title}}' },
) =>
  workflowGraph.parse({
    nextNodeId: 4,
    nodes: {
      trigger: { kind: 'trigger', ref: 'github.issue_opened', params: {}, next: 'node_1' },
      node_1: {
        kind: 'condition',
        ref: null,
        params: { join: 'AND', rules: [{ key: 'trigger.kind', operator: 'eq', value: 'bug' }] },
        then,
        else: 'node_3',
      },
      node_2: { kind: 'reaction', ref: 'discord.send_message', params, next: null },
      node_3: { kind: 'reaction', ref: 'discord.send_dm', params: {}, next: null },
    },
  });

let pg: StartedPostgreSqlContainer;
let db: Db & { $client: { end(): Promise<void> } };
let repo: EngineRepository;
const jobs: ReactionJob[] = [];
let n = 0;

/** A fresh enabled workflow; `enabled: false` models a disabled one. */
const setup = (g: WorkflowGraph, enabled = true) => {
  const workflowId = crypto.randomUUID();
  const reader = {
    current: async (id: string) =>
      id === workflowId ? { userId: user, enabled, version: 1, graph: g } : undefined,
  } as unknown as WorkflowReader;
  const service = new EngineService(reader, repo, {
    dispatch: async (job: ReactionJob) => void jobs.push(job),
  });
  const fire = (data: Record<string, unknown>, eventKey = `event-${++n}`) =>
    service.onEventDetected({ triggerId: workflowId, eventKey, data: data as never });
  return { workflowId, fire };
};
const rows = async (workflowId: string) => {
  const [run] = await db.select().from(runs).where(eq(runs.workflowId, workflowId));
  const results = run
    ? await db.select().from(nodeResults).where(eq(nodeResults.runId, run.id))
    : [];
  return { run, byNode: Object.fromEntries(results.map((r) => [r.nodeId, r])) };
};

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
  repo = new EngineRepository(db, { getOrThrow: () => 65_536 } as unknown as ConfigService);
});

afterAll(async () => {
  await db?.$client.end();
  await pg?.stop();
});

describe('a detected event', () => {
  test('creates one run on attempt 1 even when the message is redelivered', async () => {
    const { workflowId, fire } = setup(graph('node_2'));
    await fire({ kind: 'bug', title: 'Crash' }, 'same');
    await fire({ kind: 'bug', title: 'Crash' }, 'same');
    const { run } = await rows(workflowId);
    expect(run).toMatchObject({ attempt: 1, status: 'running' });
    expect(await db.select().from(runs).where(eq(runs.workflowId, workflowId))).toHaveLength(1);
  });

  test('records the trigger payload, every node, and skips the untaken branch', async () => {
    const { workflowId, fire } = setup(graph('node_2'));
    jobs.length = 0;
    await fire({ kind: 'bug', title: 'Crash' });
    const { byNode } = await rows(workflowId);
    expect(byNode.trigger).toMatchObject({
      status: 'succeeded',
      output: { value: { title: 'Crash' } },
    });
    expect(byNode.node_1).toMatchObject({ status: 'succeeded', decision: { branch: 'then' } });
    expect(byNode.node_2).toMatchObject({ status: 'running', input: { value: { text: 'Crash' } } });
    expect(byNode.node_3).toMatchObject({ status: 'skipped', skippedBy: 'node_1' });
    expect(jobs).toEqual([
      expect.objectContaining({
        nodeId: 'node_2',
        reaction: 'discord.send_message',
        params: { text: 'Crash' },
      }),
    ]);
  });

  test('passes a value holding template syntax as plain data', async () => {
    const { fire } = setup(graph('node_2'));
    jobs.length = 0;
    await fire({ kind: 'bug', title: '{{ trigger.kind }} ${process.exit()}' });
    expect(jobs[0]!.params).toEqual({ text: '{{ trigger.kind }} ${process.exit()}' });
  });

  test('a missing key fails the node at once, cancels what follows and fails the run', async () => {
    const { workflowId, fire } = setup(graph('node_2', { text: '{{trigger.absent}}' }));
    jobs.length = 0;
    await fire({ kind: 'bug' });
    const { run, byNode } = await rows(workflowId);
    expect(byNode.node_2).toMatchObject({
      status: 'failed',
      error: { code: 'missing_key', retryable: false },
    });
    expect(run).toMatchObject({ status: 'failed' });
    expect(run!.finishedAt).not.toBeNull();
    expect(jobs).toEqual([]);
  });

  test('a failed condition cancels both branches', async () => {
    const { workflowId, fire } = setup(graph('node_2'));
    await fire({ title: 'no kind' });
    const { run, byNode } = await rows(workflowId);
    expect(byNode.node_1).toMatchObject({ status: 'failed', error: { code: 'missing_key' } });
    expect(byNode.node_2).toMatchObject({ status: 'canceled', skippedBy: 'node_1' });
    expect(byNode.node_3).toMatchObject({ status: 'canceled', skippedBy: 'node_1' });
    expect(run!.status).toBe('failed');
  });

  test('an empty branch ends the run succeeded', async () => {
    const { workflowId, fire } = setup(graph(null));
    await fire({ kind: 'bug' });
    const { run, byNode } = await rows(workflowId);
    expect(run!.status).toBe('succeeded');
    expect(byNode.node_3).toMatchObject({ status: 'skipped' });
  });

  test('a disabled workflow starts no run', async () => {
    const { workflowId, fire } = setup(graph('node_2'), false);
    await fire({ kind: 'bug' });
    expect((await rows(workflowId)).run).toBeUndefined();
  });
});
