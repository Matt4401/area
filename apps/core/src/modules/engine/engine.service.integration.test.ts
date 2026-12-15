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
import { nodeResults, nodeTries, outbox, runs } from './engine.schema.ts';
import { EngineService } from './engine.service.ts';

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
let n = 0;

/** A fresh enabled workflow; `enabled: false` models a disabled one. */
const setup = (g: WorkflowGraph, enabled = true) => {
  const workflowId = crypto.randomUUID();
  const reader = {
    trigger: async (id: string) =>
      id === workflowId ? { workflowId, userId: user, enabled, version: 1, graph: g } : undefined,
  } as unknown as WorkflowReader;
  const service = new EngineService(reader, repo, {
    getOrThrow: () => [1000, 5000, 25000],
  } as unknown as ConfigService);
  const fire = (data: Record<string, unknown>, eventKey = `event-${++n}`) =>
    service.onEventDetected({ triggerId: workflowId, eventKey, data: data as never }, db);
  /** A connector's result for a try of `nodeId`; a 503 on try 1 of node_2 unless overridden. */
  const result = async (over: Record<string, unknown> = {}) => {
    const { run } = await rows(workflowId);
    await service.onJobResult(
      {
        runId: run!.id,
        attempt: 1,
        try: 1,
        nodeId: 'node_2',
        startedAt: '2026-12-15T10:00:00.000Z',
        durationMs: 40,
        status: 'failed',
        error: { code: 'http_503', message: 'Discord said 503', retryable: true },
        ...over,
      } as never,
      db,
    );
  };
  return { workflowId, fire, result, service };
};
const rows = async (workflowId: string) => {
  const [run] = await db.select().from(runs).where(eq(runs.workflowId, workflowId));
  const results = run
    ? await db.select().from(nodeResults).where(eq(nodeResults.runId, run.id))
    : [];
  const queued = (await db.select().from(outbox).orderBy(outbox.createdAt)).filter(
    (row) => (row.message as { payload: { runId?: string } }).payload.runId === run?.id,
  );
  const tries = run ? await db.select().from(nodeTries).where(eq(nodeTries.runId, run.id)) : [];
  return {
    run,
    byNode: Object.fromEntries(results.map((r) => [r.nodeId, r])),
    /** What the engine put in its outbox for the run: the queue and the message payload. */
    queued: queued.map((row) => ({
      queue: row.queue,
      id: row.id,
      ...(row.message as { payload: Record<string, unknown> }).payload,
    })) as ({ queue: string; id: string } & Record<string, unknown>)[],
    tries: tries.sort((a, b) => a.try - b.try),
  };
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
    await fire({ kind: 'bug', title: 'Crash' });
    const { byNode, queued } = await rows(workflowId);
    expect(byNode.trigger).toMatchObject({
      status: 'succeeded',
      output: { value: { title: 'Crash' } },
    });
    expect(byNode.node_1).toMatchObject({ status: 'succeeded', decision: { branch: 'then' } });
    expect(byNode.node_2).toMatchObject({ status: 'running', input: { value: { text: 'Crash' } } });
    expect(byNode.node_3).toMatchObject({ status: 'skipped', skippedBy: 'node_1' });
    expect(queued).toEqual([
      expect.objectContaining({
        queue: 'connector.discord',
        try: 1,
        nodeId: 'node_2',
        reaction: 'discord.send_message',
        params: { text: 'Crash' },
      }),
    ]);
  });

  test('passes a value holding template syntax as plain data', async () => {
    const { workflowId, fire } = setup(graph('node_2'));
    await fire({ kind: 'bug', title: '{{ trigger.kind }} ${process.exit()}' });
    expect((await rows(workflowId)).queued[0]!.params).toEqual({
      text: '{{ trigger.kind }} ${process.exit()}',
    });
  });

  test('a missing key fails the node at once, cancels what follows and fails the run', async () => {
    const { workflowId, fire } = setup(graph('node_2', { text: '{{trigger.absent}}' }));
    await fire({ kind: 'bug' });
    const { run, byNode, queued } = await rows(workflowId);
    expect(byNode.node_2).toMatchObject({
      status: 'failed',
      error: { code: 'missing_key', retryable: false },
    });
    expect(run).toMatchObject({ status: 'failed' });
    expect(run!.finishedAt).not.toBeNull();
    expect(queued).toEqual([]);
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

  test('an unknown trigger id starts no run', async () => {
    const { workflowId, service } = setup(graph('node_2'));
    const unknown = crypto.randomUUID();
    await service.onEventDetected({ triggerId: unknown, eventKey: 'e', data: {} }, db);
    const [run] = await db.select().from(runs).where(eq(runs.workflowId, unknown));
    expect(run).toBeUndefined();
    expect((await rows(workflowId)).run).toBeUndefined();
  });
});

/** trigger → node_1 (reaction) → node_2 (reaction reading node_1's output). */
const chain = (second: Record<string, unknown> = { text: '{{node_2.messageId}}' }) =>
  workflowGraph.parse({
    nextNodeId: 4,
    nodes: {
      trigger: { kind: 'trigger', ref: 'github.issue_opened', params: {}, next: 'node_2' },
      node_2: {
        kind: 'reaction',
        ref: 'discord.send_message',
        params: { text: '{{trigger.title}}' },
        next: 'node_3',
      },
      node_3: { kind: 'reaction', ref: 'discord.send_dm', params: second, next: null },
    },
  });
const ok = (data: Record<string, unknown>) => ({ status: 'succeeded', data, error: undefined });

describe('a job result', () => {
  test('continues the walk with the node output, then ends the run', async () => {
    const { workflowId, fire, result } = setup(chain());
    await fire({ title: 'Crash' });
    await result(ok({ messageId: 'm1' }));
    let state = await rows(workflowId);
    expect(state.byNode.node_2).toMatchObject({
      status: 'succeeded',
      input: { value: { text: 'Crash' } },
      output: { value: { messageId: 'm1' } },
    });
    expect(state.byNode.node_3).toMatchObject({ status: 'running' });
    expect(state.queued[1]).toMatchObject({
      queue: 'connector.discord',
      nodeId: 'node_3',
      try: 1,
      params: { text: 'm1' },
    });
    await result({ ...ok({}), nodeId: 'node_3' });
    state = await rows(workflowId);
    expect(state.run).toMatchObject({ status: 'succeeded' });
  });

  test('a stored copy never feeds a node: a redacted key is missing, not sent as text', async () => {
    const { workflowId, fire, result } = setup(chain({ text: '{{node_2.api_key}}' }));
    await fire({ title: 'Crash' });
    await result(ok({ api_key: 'k' }));
    const { byNode, run } = await rows(workflowId);
    expect(byNode.node_3).toMatchObject({ status: 'failed', error: { code: 'missing_key' } });
    expect(run).toMatchObject({ status: 'failed' });
  });

  test('a transient error is retried 3 times, then the node and run fail and the job is dead-lettered', async () => {
    const { workflowId, fire, result } = setup(chain());
    await fire({ title: 'Crash' });
    for (const n of [1, 2, 3]) {
      await result({ try: n });
      const { byNode, queued } = await rows(workflowId);
      expect(byNode.node_2).toMatchObject({ status: 'running' });
      expect(queued.at(-1)).toMatchObject({
        queue: `connector.discord.retry.${n}`,
        try: n + 1,
        params: { text: 'Crash' },
      });
    }
    await result({ try: 4 });
    const { run, byNode, queued, tries } = await rows(workflowId);
    expect(byNode.node_2).toMatchObject({
      status: 'failed',
      deadLettered: true,
      error: { code: 'http_503', retryable: true },
    });
    expect(byNode.node_3).toMatchObject({ status: 'canceled', skippedBy: 'node_2' });
    expect(run).toMatchObject({ status: 'failed' });
    expect(run!.finishedAt).not.toBeNull();
    expect(queued.at(-1)).toMatchObject({ queue: 'connector.discord.dlq', try: 4 });
    expect(new Set(queued.map((q) => q.id)).size).toBe(queued.length);
    expect(tries.map((t) => [t.try, t.errorCode, t.delayMs, t.durationMs])).toEqual([
      [1, 'http_503', 1000, 40],
      [2, 'http_503', 5000, 40],
      [3, 'http_503', 25000, 40],
      [4, 'http_503', null, 40],
    ]);
    expect(tries[0]!.startedAt).toEqual(new Date('2026-12-15T10:00:00.000Z'));
  });

  test('a success after a failed try ends the node succeeded and keeps the failed try', async () => {
    const { workflowId, fire, result } = setup(chain());
    await fire({ title: 'Crash' });
    await result({ try: 1 });
    await result({ ...ok({ messageId: 'm1' }), try: 2 });
    const { byNode, tries } = await rows(workflowId);
    expect(byNode.node_2).toMatchObject({ status: 'succeeded', deadLettered: false });
    expect(tries.map((t) => t.errorCode)).toEqual(['http_503', null]);
  });

  test('a permanent error fails the node at once, with no retry and no dead letter', async () => {
    const { workflowId, fire, result } = setup(chain());
    await fire({ title: 'Crash' });
    await result({ error: { code: 'channel_gone', message: 'no such channel', retryable: false } });
    const { run, byNode, queued, tries } = await rows(workflowId);
    expect(byNode.node_2).toMatchObject({ status: 'failed', deadLettered: false });
    expect(byNode.node_3).toMatchObject({ status: 'canceled', skippedBy: 'node_2' });
    expect(run).toMatchObject({ status: 'failed' });
    expect(queued.map((q) => q.queue)).toEqual(['connector.discord']);
    expect(tries).toHaveLength(1);
  });

  test('a duplicate, out-of-order, stale-attempt or late result changes nothing', async () => {
    const { workflowId, fire, result } = setup(chain());
    await fire({ title: 'Crash' });
    await result({ try: 1 });
    const before = await rows(workflowId);
    await result({ try: 1 }); // duplicate of a recorded try
    await result({ try: 3 }); // a try that was never published
    await result({ attempt: 2 }); // another attempt
    await result({ nodeId: 'node_3' }); // a node that is not running
    expect(await rows(workflowId)).toEqual(before);

    await result({ try: 2 });
    await result({ try: 3 });
    await result({ try: 4 }); // dead-lettered, run failed
    const failed = await rows(workflowId);
    await result({ ...ok({ messageId: 'late' }), try: 5 }); // late result of a finished run
    await result({ ...ok({ messageId: 'late' }), try: 4 });
    expect(await rows(workflowId)).toEqual(failed);
  });
});
