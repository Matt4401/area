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
import { runs } from './engine.schema.ts';
import { RunHistoryRepository } from './run-history.repository.ts';
import { RunHistoryService } from './run-history.service.ts';
import { RunsController } from './runs.controller.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
const alice = '00000000-0000-4000-8000-00000000000a';
const bob = '00000000-0000-4000-8000-00000000000b';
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

const call = async (url: string, user: string | null = alice) => {
  const res = await app.inject({
    method: 'GET',
    url: `/api${url}`,
    headers: user ? { 'x-test-user': user } : {},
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
  engine = new EngineRepository(db, { getOrThrow: () => 65_536 } as unknown as ConfigService);
  const moduleRef = await Test.createTestingModule({
    imports: [
      AuthKitModule.forRoot({ imports: [StubAuthModule], authenticator: StubAuthenticator }),
    ],
    controllers: [RunsController],
    providers: [
      RunHistoryRepository,
      RunHistoryService,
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
