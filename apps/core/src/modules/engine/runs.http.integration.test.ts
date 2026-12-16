// Over HTTP: real controller, service and repositories on a real PostgreSQL (Testcontainers) with
// the committed engine migrations. A stub Authenticator reads the user from `x-test-user`; the
// workflow module is a stub WorkflowReader that knows who owns which workflow.
import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { Injectable, type INestApplication, Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { type Authenticator, AuthKitModule } from '@area/auth-kit';
import type { ConfigService } from '@area/config';
import { type WorkflowGraph, workflowGraph } from '@area/contracts';
import { type Db, getDbToken, runMigrations } from '@area/db';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { ZodValidationPipe } from 'nestjs-zod';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ProblemDetailsFilter } from '#modules/gateway/http/problem-details.filter.ts';
import { WorkflowReader } from '#modules/workflow/workflow.reader.ts';
import { EngineRepository } from './engine.repository.ts';
import { EngineService } from './engine.service.ts';
import { runAttempts, runs } from './engine.schema.ts';
import { RunHistoryRepository } from './run-history.repository.ts';
import { RunHistoryService } from './run-history.service.ts';
import { RunsController } from './runs.controller.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
const alice = '00000000-0000-4000-8000-00000000000a';
const bob = '00000000-0000-4000-8000-00000000000b';
/** trigger -> condition -> then: node_2 -> node_3, else: node_4. */
const branching: WorkflowGraph = workflowGraph.parse({
  nextNodeId: 5,
  nodes: {
    trigger: { kind: 'trigger', ref: 'github.issue_opened', params: {}, next: 'node_1' },
    node_1: {
      kind: 'condition',
      ref: null,
      params: {
        join: 'AND',
        rules: [{ key: 'trigger.title', operator: 'eq', value: 'Bug' }],
      },
      then: 'node_2',
      else: 'node_4',
    },
    node_2: { kind: 'reaction', ref: 'discord.send_message', params: {}, next: 'node_3' },
    node_3: { kind: 'reaction', ref: 'discord.send_message', params: {}, next: null },
    node_4: { kind: 'reaction', ref: 'discord.send_message', params: {}, next: null },
  },
});
const graph: WorkflowGraph = workflowGraph.parse({
  nextNodeId: 2,
  nodes: {
    trigger: { kind: 'trigger', ref: 'github.issue_opened', params: {}, next: 'node_1' },
    node_1: { kind: 'reaction', ref: 'discord.send_message', params: {}, next: null },
  },
});

/** Workflow id → owner. */
const owners = new Map<string, string>();

@Injectable()
class StubWorkflowReader {
  owns(userId: string, workflowId: string) {
    return Promise.resolve(owners.get(workflowId) === userId);
  }
  current() {
    return Promise.resolve(undefined);
  }
}
@Injectable()
class StubAuthenticator implements Authenticator {
  authenticate(headers: Record<string, string | string[] | undefined>) {
    const userId = headers['x-test-user'];
    return Promise.resolve(typeof userId === 'string' ? { userId } : null);
  }
}
@Module({ providers: [StubAuthenticator], exports: [StubAuthenticator] })
class StubAuthModule {}

type Body = Record<string, unknown> & { code?: string };

let pg: StartedPostgreSqlContainer;
let db: Db & { $client: { end(): Promise<void> } };
let app: NestFastifyApplication & INestApplication;
let engine: EngineRepository;

const call = async (url: string, user: string | null = alice, payload?: object) => {
  const res = await app.inject({
    method: payload ? 'POST' : 'GET',
    url: `/api${url}`,
    headers: user ? { 'x-test-user': user } : {},
    ...(payload ? { payload } : {}),
  });
  return { status: res.statusCode, body: res.json<Body>() };
};

const workflow = (owner = alice) => {
  const id = crypto.randomUUID();
  owners.set(id, owner);
  return id;
};

let events = 0;
/** A run of `workflowId` started at `startedAt`, ended with `status`. */
const run = async (
  workflowId: string,
  status: 'running' | 'succeeded' | 'failed' = 'succeeded',
  startedAt?: Date,
) => {
  const { id } = await engine.createRun({
    workflowId,
    version: 1,
    userId: owners.get(workflowId)!,
    graph,
    eventKey: `event-${++events}`,
    trigger: { title: 'Bug' },
  });
  if (startedAt) await db.update(runs).set({ startedAt }).where(eq(runs.id, id));
  if (status === 'failed')
    await engine.writeNodeResult({
      runId: id,
      attempt: 1,
      nodeId: 'node_1',
      status: 'failed',
      error: { code: 'upstream_rejected', message: 'the service answered 403', retryable: false },
    });
  if (status !== 'running') await engine.finishRun(id, 1, status);
  return id;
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
  engine = new EngineRepository(db, { getOrThrow: () => 1_024 } as unknown as ConfigService);
  const moduleRef = await Test.createTestingModule({
    imports: [
      AuthKitModule.forRoot({ imports: [StubAuthModule], authenticator: StubAuthenticator }),
    ],
    controllers: [RunsController],
    providers: [
      RunHistoryRepository,
      RunHistoryService,
      { provide: EngineRepository, useFactory: () => engine },
      {
        provide: EngineService,
        useFactory: (reader: WorkflowReader) =>
          new EngineService(
            reader,
            engine,
            { getOrThrow: () => [1000] } as unknown as ConfigService,
            db,
          ),
        inject: [WorkflowReader],
      },
      { provide: WorkflowReader, useClass: StubWorkflowReader },
      { provide: getDbToken('engine'), useValue: db },
      { provide: APP_PIPE, useClass: ZodValidationPipe },
      { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    ],
  }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  app.setGlobalPrefix('api');
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app?.close();
  await db?.$client.end();
  await pg?.stop();
});

describe('GET /api/workflows/:id/runs', () => {
  test('needs a session', async () => {
    expect((await call(`/workflows/${workflow()}/runs`, null)).status).toBe(401);
  });

  test("another user's workflow and an unknown one answer 404", async () => {
    const id = workflow(bob);
    await run(id);
    expect(await call(`/workflows/${id}/runs`)).toMatchObject({
      status: 404,
      body: { code: 'not_found' },
    });
    expect((await call(`/workflows/${crypto.randomUUID()}/runs`)).status).toBe(404);
  });

  test('lists summaries newest first, with the trigger and the error code, and no payload', async () => {
    const id = workflow();
    const old = await run(id, 'failed', new Date('2026-12-01T10:00:00Z'));
    const recent = await run(id, 'succeeded', new Date('2026-12-02T10:00:00Z'));
    const { status, body } = await call(`/workflows/${id}/runs`);
    expect(status).toBe(200);
    expect(body).toEqual({
      items: [
        expect.objectContaining({ id: recent, status: 'succeeded', errorCode: null }),
        {
          id: old,
          workflowId: id,
          version: 1,
          status: 'failed',
          attempt: 1,
          trigger: { action: 'github.issue_opened', eventKey: expect.any(String) as string },
          startedAt: '2026-12-01T10:00:00.000Z',
          finishedAt: expect.any(String) as string,
          errorCode: 'upstream_rejected',
        },
      ],
      nextCursor: null,
    });
    expect(JSON.stringify(body)).not.toContain('Bug');
  });

  test('filters by status', async () => {
    const id = workflow();
    await run(id, 'succeeded');
    const failed = await run(id, 'failed');
    const running = await run(id, 'running');
    const ids = async (status: string) =>
      ((await call(`/workflows/${id}/runs?status=${status}`)).body.items as { id: string }[]).map(
        (r) => r.id,
      );
    expect(await ids('failed')).toEqual([failed]);
    expect(await ids('running')).toEqual([running]);
  });

  test('pages with a cursor that stays stable while new runs arrive', async () => {
    const id = workflow();
    // Same start time down to the microsecond: the id breaks the tie.
    const same = new Date('2026-12-03T10:00:00.123Z');
    const created = [];
    for (let i = 0; i < 5; i++) created.push(await run(id, 'succeeded', same));
    await db.execute(
      sql`update runs set started_at = started_at + interval '1 microsecond' where id = ${created[4]}`,
    );

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const query: string = cursor ? `&cursor=${cursor}` : '';
      const { body } = await call(`/workflows/${id}/runs?limit=2${query}`);
      seen.push(...(body.items as { id: string }[]).map((r) => r.id));
      cursor = body.nextCursor as string | null;
      // A run arriving between two pages shows on a fresh first page, never inside this walk.
      if (pages++ === 0) await run(id, 'running');
    } while (cursor);

    expect(pages).toBe(3);
    expect(seen).toHaveLength(5);
    expect(new Set(seen)).toEqual(new Set(created));
    expect(seen[0]).toBe(created[4]);
  });

  test('a cursor this API did not return answers 400 invalid_cursor', async () => {
    const id = workflow();
    for (const cursor of ['nope', Buffer.from('{"id":1}').toString('base64url')])
      expect(await call(`/workflows/${id}/runs?cursor=${cursor}`)).toMatchObject({
        status: 400,
        body: { code: 'invalid_cursor' },
      });
  });

  test('a bad limit or status answers 400 validation_failed', async () => {
    const id = workflow();
    for (const query of ['limit=0', 'limit=101', 'status=canceled'])
      expect((await call(`/workflows/${id}/runs?${query}`)).body.code).toBe('validation_failed');
  });
});

/**
 * A run of `branching` on attempt 1: the condition took `then`, node_2 failed after two tries,
 * node_3 was canceled, node_4 skipped.
 */
const branchingRun = async (owner = alice) => {
  const workflowId = workflow(owner);
  const { id } = await engine.createRun({
    workflowId,
    version: 1,
    userId: owner,
    graph: branching,
    eventKey: `event-${++events}`,
    trigger: { title: 'Bug' },
  });
  const key = { runId: id, attempt: 1 };
  const t0 = new Date('2026-12-05T10:00:00Z');
  await engine.writeNodeResult({
    ...key,
    nodeId: 'trigger',
    status: 'succeeded',
    output: { title: 'Bug', token: 'secret-value' },
    startedAt: t0,
    finishedAt: t0,
  });
  await engine.writeNodeResult({
    ...key,
    nodeId: 'node_1',
    status: 'succeeded',
    decision: {
      join: 'AND',
      rules: [{ key: 'trigger.title', operator: 'eq', value: 'Bug', actual: 'Bug', matched: true }],
      branch: 'then',
    },
    startedAt: t0,
    finishedAt: t0,
  });
  await engine.writeNodeResult({
    ...key,
    nodeId: 'node_4',
    status: 'skipped',
    skippedBy: 'node_1',
  });
  await engine.writeNodeResult({
    ...key,
    nodeId: 'node_2',
    status: 'running',
    input: { text: 'x'.repeat(2_000) },
    startedAt: t0,
  });
  for (const n of [1, 2])
    await engine.writeTry({
      ...key,
      nodeId: 'node_2',
      try: n,
      startedAt: t0,
      durationMs: 30,
      errorCode: 'upstream_unavailable',
      delayMs: n === 1 ? 1_000 : null,
    });
  await engine.endNode({
    ...key,
    nodeId: 'node_2',
    status: 'failed',
    error: { code: 'upstream_unavailable', message: 'the service answered 503', retryable: true },
    deadLettered: true,
  });
  await engine.writeNodeResult({
    ...key,
    nodeId: 'node_3',
    status: 'canceled',
    skippedBy: 'node_2',
  });
  await engine.finishRun(id, 1, 'failed');
  return id;
};

describe('GET /api/runs/:id', () => {
  test("another user's run and an unknown one answer 404", async () => {
    const id = await branchingRun(bob);
    expect(await call(`/runs/${id}`)).toMatchObject({ status: 404, body: { code: 'not_found' } });
    expect((await call(`/runs/${crypto.randomUUID()}`)).status).toBe(404);
    expect((await call(`/runs/${id}`, null)).status).toBe(401);
  });

  test('lists every node of the version in graph order, with status, tries and branch', async () => {
    const id = await branchingRun();
    const { status, body } = await call(`/runs/${id}`);
    expect(status).toBe(200);
    expect(body).toMatchObject({
      id,
      status: 'failed',
      attempt: 1,
      errorCode: 'upstream_unavailable',
      purgedAt: null,
      shownAttempt: 1,
      graph: branching,
      attempts: [{ attempt: 1, mode: 'initial', version: 1, status: 'failed', debug: false }],
    });
    const nodes = body.nodes as Record<string, unknown>[];
    expect(nodes.map((n) => [n.nodeId, n.status])).toEqual([
      ['trigger', 'succeeded'],
      ['node_1', 'succeeded'],
      ['node_2', 'failed'],
      ['node_3', 'canceled'],
      ['node_4', 'skipped'],
    ]);
    expect(nodes[1]).toMatchObject({ branch: 'then', tries: 0 });
    expect(nodes[2]).toMatchObject({
      tries: 2,
      deadLettered: true,
      error: { code: 'upstream_unavailable', retryable: true },
    });
    expect(nodes[4]).toMatchObject({ skippedBy: 'node_1', branch: null });
    // No payload in the detail: neither the trigger data nor a node input.
    for (const field of ['"input"', '"output"', '"logs"', '"decision"'])
      expect(JSON.stringify(body)).not.toContain(field);
    expect(JSON.stringify(body)).not.toContain('xxxx');
  });

  test('a node the walk has not reached is pending', async () => {
    const workflowId = workflow();
    const { id } = await engine.createRun({
      workflowId,
      version: 1,
      userId: alice,
      graph,
      eventKey: `event-${++events}`,
      trigger: {},
    });
    const { body } = await call(`/runs/${id}`);
    expect(body.status).toBe('running');
    expect((body.nodes as { status: string }[]).map((n) => n.status)).toEqual([
      'pending',
      'pending',
    ]);
  });

  test('shows an older attempt with ?attempt=, and an unknown attempt answers 404', async () => {
    const id = await branchingRun();
    await db.insert(runAttempts).values({ runId: id, attempt: 2, version: 1, mode: 'failed' });
    await db.update(runs).set({ attempt: 2, status: 'running' }).where(eq(runs.id, id));

    const current = await call(`/runs/${id}`);
    expect(current.body).toMatchObject({ attempt: 2, shownAttempt: 2, errorCode: null });
    expect((current.body.nodes as { status: string }[]).every((n) => n.status === 'pending')).toBe(
      true,
    );
    expect((current.body.attempts as unknown[]).length).toBe(2);

    const first = await call(`/runs/${id}?attempt=1`);
    expect(first.body).toMatchObject({ attempt: 2, shownAttempt: 1 });
    expect((first.body.nodes as { status: string }[])[2]!.status).toBe('failed');

    expect((await call(`/runs/${id}?attempt=3`)).status).toBe(404);
    expect((await call(`/runs/${id}?attempt=0`)).body.code).toBe('validation_failed');
  });
});

describe('GET /api/runs/:id/nodes/:nodeId', () => {
  test('returns the decision of a condition with each rule and the branch taken', async () => {
    const id = await branchingRun();
    const { status, body } = await call(`/runs/${id}/nodes/node_1`);
    expect(status).toBe(200);
    expect(body).toMatchObject({
      nodeId: 'node_1',
      attempt: 1,
      status: 'succeeded',
      decision: { join: 'AND', branch: 'then', rules: [{ actual: 'Bug', matched: true }] },
      purgedAt: null,
    });
  });

  test('returns a failed node with its error and every try; a large input is flagged truncated', async () => {
    const id = await branchingRun();
    const { body } = await call(`/runs/${id}/nodes/node_2`);
    expect(body).toMatchObject({
      status: 'failed',
      input: { truncated: true },
      output: null,
      error: { code: 'upstream_unavailable' },
      deadLettered: true,
      tries: [
        { number: 1, durationMs: 30, errorCode: 'upstream_unavailable', delayMs: 1_000 },
        { number: 2, delayMs: null },
      ],
      purgedAt: null,
    });
    expect(body.input).not.toHaveProperty('value');
  });

  test('a stored output keeps its value, with tokens redacted', async () => {
    const id = await branchingRun();
    const { body } = await call(`/runs/${id}/nodes/trigger`);
    expect(body.output).toMatchObject({
      truncated: false,
      value: { title: 'Bug', token: '[redacted]' },
    });
  });

  test('a purged payload is null with purgedAt set; a kept one has purgedAt null', async () => {
    const id = await branchingRun();
    const at = new Date('2026-12-20T00:00:00Z');
    await db.execute(
      sql`update node_results set input = null, output = null, logs = null, purged_at = ${at}
          where run_id = ${id} and node_id = 'trigger'`,
    );
    await db.update(runs).set({ trigger: null, purgedAt: at }).where(eq(runs.id, id));

    expect((await call(`/runs/${id}/nodes/trigger`)).body).toMatchObject({
      output: null,
      purgedAt: at.toISOString(),
    });
    expect((await call(`/runs/${id}/nodes/node_4`)).body).toMatchObject({
      status: 'skipped',
      output: null,
      purgedAt: null,
    });
    expect((await call(`/runs/${id}`)).body.purgedAt).toBe(at.toISOString());
  });

  test('a node of the graph not reached yet is pending; a node not in the graph is 404', async () => {
    const workflowId = workflow();
    const { id } = await engine.createRun({
      workflowId,
      version: 1,
      userId: alice,
      graph,
      eventKey: `event-${++events}`,
      trigger: {},
    });
    expect((await call(`/runs/${id}/nodes/node_1`)).body).toMatchObject({
      status: 'pending',
      tries: [],
      input: null,
    });
    expect((await call(`/runs/${id}/nodes/node_9`)).status).toBe(404);
    expect((await call(`/runs/${id}/nodes/bad`)).body.code).toBe('validation_failed');
  });

  test("another user's run answers 404", async () => {
    const id = await branchingRun(bob);
    expect((await call(`/runs/${id}/nodes/trigger`)).status).toBe(404);
  });
});

describe('POST /api/runs/:id/rerun', () => {
  test('starts the next attempt and answers 202 with it', async () => {
    const id = await branchingRun();
    expect(await call(`/runs/${id}/rerun`, alice, { mode: 'all' })).toEqual({
      status: 202,
      body: { runId: id, attempt: 2 },
    });
    const { body } = await call(`/runs/${id}`);
    expect(body).toMatchObject({ status: 'running', attempt: 2, shownAttempt: 2 });
    expect((body.attempts as { mode: string }[]).map((a) => a.mode)).toEqual(['initial', 'all']);
  });

  test('answers each refusal with its problem code', async () => {
    const id = await branchingRun();
    expect(
      await call(`/runs/${id}/rerun`, alice, { mode: 'failed', useCurrentVersion: true }),
    ).toMatchObject({ status: 422, body: { code: 'rerun_option_not_allowed' } });
    expect(await call(`/runs/${id}/rerun`, bob, { mode: 'all' })).toMatchObject({
      status: 404,
      body: { code: 'not_found' },
    });
    expect((await call(`/runs/${id}/rerun`, alice, { mode: 'some' })).body.code).toBe(
      'validation_failed',
    );
    await call(`/runs/${id}/rerun`, alice, { mode: 'all' });
    expect(await call(`/runs/${id}/rerun`, alice, { mode: 'all' })).toMatchObject({
      status: 409,
      body: { code: 'run_running' },
    });
  });
});
