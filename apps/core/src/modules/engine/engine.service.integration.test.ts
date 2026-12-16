// Against a real PostgreSQL (Testcontainers) with the committed engine migrations.
import { fileURLToPath } from 'node:url';
import { type WorkflowGraph, workflowGraph } from '@area/contracts';
import type { ConfigService } from '@area/config';
import { type Db, runMigrations } from '@area/db';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { WorkflowReader } from '#modules/workflow/workflow.reader.ts';
import { EngineRepository } from './engine.repository.ts';
import { nodeResults, nodeTries, outbox, runAttempts, runs } from './engine.schema.ts';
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

/**
 * A fresh enabled workflow; `enabled: false` models a disabled one. `current` is what the
 * workflow module holds now, for a re-run with `useCurrentVersion`.
 */
const setup = (
  g: WorkflowGraph,
  enabled = true,
  current: { status: 'draft' | 'valid'; version: number; graph: WorkflowGraph } | null = {
    status: 'valid',
    version: 1,
    graph: g,
  },
) => {
  const workflowId = crypto.randomUUID();
  const reader = {
    trigger: async (id: string) =>
      id === workflowId ? { workflowId, userId: user, enabled, version: 1, graph: g } : undefined,
    current: async (id: string) =>
      id === workflowId && current ? { userId: user, ...current } : undefined,
  } as unknown as WorkflowReader;
  const service = new EngineService(
    reader,
    repo,
    { getOrThrow: () => [1000, 5000, 25000] } as unknown as ConfigService,
    db,
  );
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

describe('a re-run', () => {
  const opts = { useCurrentVersion: false, debug: false };
  /** chain(): node_2 succeeded, node_3 failed for good; the run ended failed on attempt 1. */
  const failedRun = async (g = chain(), current?: Parameters<typeof setup>[2]) => {
    const ctx = setup(g, true, current);
    await ctx.fire({ title: 'Crash' });
    await ctx.result(ok({ messageId: 'm1' }));
    await ctx.result({
      nodeId: 'node_3',
      error: { code: 'channel_gone', message: 'no such channel', retryable: false },
    });
    const { run } = await rows(ctx.workflowId);
    expect(run).toMatchObject({ status: 'failed', attempt: 1 });
    return { ...ctx, runId: run!.id };
  };
  const attemptRows = async (runId: string, attempt: number) =>
    Object.fromEntries(
      (await db.select().from(nodeResults).where(eq(nodeResults.runId, runId)))
        .filter((r) => r.attempt === attempt)
        .map((r) => [r.nodeId, r]),
    );
  const refused = (promise: Promise<unknown>) =>
    promise.then(
      () => undefined,
      (err: { getStatus(): number; getResponse(): { code: string } }) => [
        err.getStatus(),
        err.getResponse().code,
      ],
    );

  test('all starts attempt 2 and runs every node again; attempt 1 stays as it was', async () => {
    const { service, workflowId, runId } = await failedRun();
    const before = await attemptRows(runId, 1);
    expect(await service.rerun(user, runId, { mode: 'all', ...opts })).toEqual({
      runId,
      attempt: 2,
    });
    const { run, queued } = await rows(workflowId);
    expect(run).toMatchObject({ attempt: 2, status: 'running', finishedAt: null });
    expect(queued.at(-1)).toMatchObject({
      nodeId: 'node_2',
      attempt: 2,
      try: 1,
      params: { text: 'Crash' },
    });
    const second = await attemptRows(runId, 2);
    expect(second.trigger).toMatchObject({
      status: 'succeeded',
      output: { value: { title: 'Crash' } },
    });
    expect(second.node_2).toMatchObject({ status: 'running' });
    expect(await attemptRows(runId, 1)).toEqual(before);
  });

  test('failed reuses what succeeded and resumes at the failed node, without sending it again', async () => {
    const { service, workflowId, runId, result } = await failedRun();
    const jobsBefore = (await rows(workflowId)).queued.length;
    await service.rerun(user, runId, { mode: 'failed', ...opts });

    const { queued } = await rows(workflowId);
    const newJobs = queued.slice(jobsBefore);
    expect(newJobs).toEqual([
      expect.objectContaining({ nodeId: 'node_3', attempt: 2, try: 1, params: { text: 'm1' } }),
    ]);
    const second = await attemptRows(runId, 2);
    expect(second.node_2).toMatchObject({
      status: 'succeeded',
      output: { value: { messageId: 'm1' } },
    });
    expect(second.node_3).toMatchObject({ status: 'running' });

    await result({ ...ok({}), nodeId: 'node_3', attempt: 2 });
    const { run } = await rows(workflowId);
    expect(run).toMatchObject({ attempt: 2, status: 'succeeded' });
    const [attempt2] = await db
      .select()
      .from(runAttempts)
      .where(and(eq(runAttempts.runId, runId), eq(runAttempts.attempt, 2)));
    expect(attempt2).toMatchObject({ mode: 'failed', version: 1, status: 'succeeded' });
  });

  test('a result of the older attempt is ignored once a re-run started', async () => {
    const { service, workflowId, runId, result } = await failedRun();
    await service.rerun(user, runId, { mode: 'failed', ...opts });
    const before = await rows(workflowId);
    await result({ ...ok({}), nodeId: 'node_3', attempt: 1, try: 2 });
    expect(await rows(workflowId)).toEqual(before);
  });

  test('a redelivered trigger event during a re-run replays nothing into the new attempt', async () => {
    const ctx = setup(chain());
    await ctx.fire({ title: 'Crash' }, 'same');
    await ctx.result(ok({ messageId: 'm1' }));
    await ctx.result({ nodeId: 'node_3', error: { code: 'x', message: 'x', retryable: false } });
    const { run } = await rows(ctx.workflowId);
    await ctx.service.rerun(user, run!.id, { mode: 'failed', ...opts });
    const before = await rows(ctx.workflowId);
    await ctx.fire({ title: 'Crash' }, 'same');
    expect(await rows(ctx.workflowId)).toEqual(before);
  });

  test('useCurrentVersion runs the latest valid version, and is refused for failed', async () => {
    const v2 = chain({ text: 'fixed' });
    const { service, runId, workflowId } = await failedRun(chain(), {
      status: 'valid',
      version: 2,
      graph: v2,
    });
    expect(
      await refused(
        service.rerun(user, runId, { mode: 'failed', useCurrentVersion: true, debug: false }),
      ),
    ).toEqual([422, 'rerun_option_not_allowed']);
    await service.rerun(user, runId, { mode: 'all', useCurrentVersion: true, debug: false });
    const [attempt2] = await db
      .select()
      .from(runAttempts)
      .where(and(eq(runAttempts.runId, runId), eq(runAttempts.attempt, 2)));
    expect(attempt2).toMatchObject({ mode: 'all', version: 2 });
    // The walk reads version 2's graph from now on.
    expect((await repo.getRun(runId))!.graph).toEqual(v2);
    expect((await rows(workflowId)).run).toMatchObject({ version: 1, attempt: 2 });
  });

  test('useCurrentVersion on a draft or a deleted workflow is refused', async () => {
    const draft = await failedRun(chain(), { status: 'draft', version: 2, graph: chain() });
    expect(
      await refused(
        draft.service.rerun(user, draft.runId, {
          mode: 'all',
          useCurrentVersion: true,
          debug: false,
        }),
      ),
    ).toEqual([422, 'workflow_not_runnable']);
    const deleted = await failedRun(chain(), null);
    expect(
      await refused(
        deleted.service.rerun(user, deleted.runId, {
          mode: 'all',
          useCurrentVersion: true,
          debug: false,
        }),
      ),
    ).toEqual([422, 'workflow_not_runnable']);
  });

  test('a running run, a run with nothing failed and a stranger are refused', async () => {
    const ctx = setup(chain());
    await ctx.fire({ title: 'Crash' });
    const { run } = await rows(ctx.workflowId);
    expect(await refused(ctx.service.rerun(user, run!.id, { mode: 'all', ...opts }))).toEqual([
      409,
      'run_running',
    ]);
    await ctx.result(ok({ messageId: 'm1' }));
    await ctx.result({ ...ok({}), nodeId: 'node_3' });
    expect(await refused(ctx.service.rerun(user, run!.id, { mode: 'failed', ...opts }))).toEqual([
      409,
      'run_nothing_failed',
    ]);
    const stranger = '00000000-0000-4000-8000-00000000000b';
    expect(await refused(ctx.service.rerun(stranger, run!.id, { mode: 'all', ...opts }))).toEqual([
      404,
      'not_found',
    ]);
    expect(await ctx.service.rerun(user, run!.id, { mode: 'all', ...opts })).toEqual({
      runId: run!.id,
      attempt: 2,
    });
  });

  test('a purged trigger or a purged output it needs is refused, and nothing starts', async () => {
    const all = await failedRun();
    await db
      .update(runs)
      .set({ trigger: null, purgedAt: new Date() })
      .where(eq(runs.id, all.runId));
    expect(await refused(all.service.rerun(user, all.runId, { mode: 'all', ...opts }))).toEqual([
      409,
      'run_payload_unavailable',
    ]);
    expect((await rows(all.workflowId)).run).toMatchObject({ attempt: 1, status: 'failed' });

    const failed = await failedRun();
    await db
      .update(nodeResults)
      .set({ output: null, purgedAt: new Date() })
      .where(and(eq(nodeResults.runId, failed.runId), eq(nodeResults.nodeId, 'node_2')));
    expect(
      await refused(failed.service.rerun(user, failed.runId, { mode: 'failed', ...opts })),
    ).toEqual([409, 'run_payload_unavailable']);
    expect(
      await db.select().from(runAttempts).where(eq(runAttempts.runId, failed.runId)),
    ).toHaveLength(1);
  });

  test('an output too large to store cannot be reused by re-run failed', async () => {
    const ctx = setup(chain());
    await ctx.fire({ title: 'Crash' });
    await ctx.result(ok({ messageId: 'x'.repeat(70_000) }));
    const { run } = await rows(ctx.workflowId);
    // The stored copy is cut, so node_3 reading it fails with missing_key (ADR-0024).
    const { byNode } = await rows(ctx.workflowId);
    expect(byNode.node_2!.output).toMatchObject({ truncated: true });
    expect(byNode.node_3).toMatchObject({ status: 'failed', error: { code: 'missing_key' } });
    expect(await refused(ctx.service.rerun(user, run!.id, { mode: 'failed', ...opts }))).toEqual([
      409,
      'run_payload_unavailable',
    ]);
  });
});

describe('debug logs (#230)', () => {
  const SECRET = 'sk-live-0123456789abcdef';
  const failNode3 = { nodeId: 'node_3', error: { code: 'x', message: 'x', retryable: false } };
  const nodeRow = async (runId: string, attempt: number, nodeId: string) =>
    (await db.select().from(nodeResults).where(eq(nodeResults.runId, runId))).find(
      (r) => r.attempt === attempt && r.nodeId === nodeId,
    )!;

  test('a normal attempt records no log line and sends no debug flag', async () => {
    const ctx = setup(chain());
    await ctx.fire({ title: 'Crash' });
    await ctx.result({ try: 1 });
    const { run, byNode, queued } = await rows(ctx.workflowId);
    expect(byNode.node_2!.logs).toBeNull();
    expect(byNode.trigger!.logs).toBeNull();
    for (const job of queued) expect(job).not.toHaveProperty('debug');
    expect(run!.attempt).toBe(1);
  });

  test('a debug re-run traces substitution, the job, connector lines and the retry delay', async () => {
    const ctx = setup(chain());
    await ctx.fire({ title: 'Crash' });
    await ctx.result(ok({ messageId: 'm1' }));
    await ctx.result(failNode3);
    const { run } = await rows(ctx.workflowId);
    await ctx.service.rerun(user, run!.id, {
      mode: 'failed',
      useCurrentVersion: false,
      debug: true,
    });

    const { queued } = await rows(ctx.workflowId);
    expect(queued.at(-1)).toMatchObject({ nodeId: 'node_3', attempt: 2, debug: true });
    expect((await nodeRow(run!.id, 2, 'node_3')).logs).toEqual([
      'param text: {{node_2.messageId}} → "m1"',
      'job sent to connector.discord, try 1',
    ]);

    await ctx.result({
      nodeId: 'node_3',
      attempt: 2,
      try: 1,
      logs: ['POST discord.com/api/v10/channels/1/messages → HTTP 503 in 40 ms'],
    });
    expect((await nodeRow(run!.id, 2, 'node_3')).logs).toEqual([
      'param text: {{node_2.messageId}} → "m1"',
      'job sent to connector.discord, try 1',
      'connector: POST discord.com/api/v10/channels/1/messages → HTTP 503 in 40 ms',
      'try 1 failed with http_503: retry in 1000 ms',
    ]);
    // The retried job keeps the flag, so the connector logs the next try too.
    expect((await rows(ctx.workflowId)).queued.at(-1)).toMatchObject({ try: 2, debug: true });
  });

  test('a debug re-run traces every rule of a condition and the branch', async () => {
    const ctx = setup(graph('node_2'));
    await ctx.fire({ kind: 'bug', title: 'Crash' });
    await ctx.result({ ...failNode3, nodeId: 'node_2' });
    const { run } = await rows(ctx.workflowId);
    await ctx.service.rerun(user, run!.id, { mode: 'all', useCurrentVersion: false, debug: true });
    expect((await nodeRow(run!.id, 2, 'node_1')).logs).toEqual([
      'rule 1: trigger.kind eq "bug", actual "bug": matched',
      'AND → branch then',
    ]);
    expect((await nodeRow(run!.id, 1, 'node_1')).logs).toBeNull();
  });

  test('no log line holds a token or a credential', async () => {
    const ctx = setup(chain({ text: 'hi', api_key: SECRET }));
    await ctx.fire({ title: `Bearer ${SECRET}` });
    await ctx.result(ok({ messageId: 'm1' }));
    await ctx.result(failNode3);
    const { run } = await rows(ctx.workflowId);
    await ctx.service.rerun(user, run!.id, { mode: 'all', useCurrentVersion: false, debug: true });
    await ctx.result({
      nodeId: 'node_2',
      attempt: 2,
      try: 1,
      logs: [`GET api.example/x?access_token=${SECRET}`],
    });
    await ctx.result({ ...ok({}), nodeId: 'node_2', attempt: 2, try: 2 });
    const logs = (await db.select().from(nodeResults).where(eq(nodeResults.runId, run!.id)))
      .flatMap((r) => r.logs ?? [])
      .join('\n');
    expect(logs).toContain('param text: {{trigger.title}}');
    expect(logs).toContain('access_token=[redacted]');
    expect(logs).not.toContain(SECRET);
  });
});
