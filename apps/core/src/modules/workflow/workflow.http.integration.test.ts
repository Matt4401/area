// Over HTTP: real controller, service and repository on a real PostgreSQL (Testcontainers) with
// the committed migration. A stub Authenticator reads the user from `x-test-user`; the catalogue
// is a static fixture behind CatalogueProvider.
import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { Injectable, type INestApplication, Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { type Authenticator, AuthKitModule } from '@area/auth-kit';
import type { NodeCatalogue, WorkflowGraph } from '@area/contracts';
import { type Db, getDbToken, runMigrations } from '@area/db';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/node-postgres';
import { ZodValidationPipe } from 'nestjs-zod';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { ProblemDetailsFilter } from '#modules/gateway/http/problem-details.filter.ts';
import { type CatalogueView, CatalogueProvider } from './catalogue.provider.ts';
import { WorkflowController } from './workflow.controller.ts';
import { WorkflowRepository } from './workflow.repository.ts';
import { WorkflowService } from './workflow.service.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
const alice = '00000000-0000-4000-8000-00000000000a';
const bob = '00000000-0000-4000-8000-00000000000b';
const text = { en: 'x' };
const node = (id: string, outputs: string[] = []) => ({
  id,
  label: text,
  description: text,
  params: [{ key: 'text', type: 'string' as const, label: text, required: false }],
  outputs: outputs.map((key) => ({ key, type: 'string' as const, label: text })),
});
const nodes: NodeCatalogue = {
  'github.issue_opened': { kind: 'action', node: node('github.issue_opened', ['title']) },
  'discord.send_message': { kind: 'reaction', node: node('discord.send_message') },
};
let unavailable = new Set<string>();

@Injectable()
class StubCatalogue extends CatalogueProvider {
  view(): Promise<CatalogueView> {
    return Promise.resolve({ nodes, unavailable });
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

type Nodes = Record<string, Record<string, unknown> & { params: Record<string, unknown> }>;
interface Body {
  id: string;
  code?: string;
  errors: unknown[];
  workflowErrors: Record<string, unknown>[];
  [key: string]: unknown;
}

let pg: StartedPostgreSqlContainer;
let db: Db & { $client: { end(): Promise<void> } };
let app: NestFastifyApplication & INestApplication;

const reaction = (next: string | null, text = 'hi') => ({
  kind: 'reaction',
  ref: 'discord.send_message',
  params: { text },
  next,
});
/** trigger -> condition -> four reactions, the first using a reference. */
const full = (mutate: (nodes: Nodes) => void = () => {}): WorkflowGraph => {
  const n: Nodes = {
    trigger: { kind: 'trigger', ref: 'github.issue_opened', params: {}, next: 'node_1' },
    node_1: {
      kind: 'condition',
      ref: null,
      params: { join: 'AND', rules: [{ key: 'trigger.title', operator: 'not_null' }] },
      then: 'node_2',
      else: null,
    },
    node_2: reaction('node_3', '{{ trigger.title }}'),
    node_3: reaction('node_4'),
    node_4: reaction('node_5'),
    node_5: reaction(null),
  };
  mutate(n);
  return { nodes: n, nextNodeId: 6 } as WorkflowGraph;
};

const call = async (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  user: string | null = alice,
  payload?: unknown,
) => {
  const res = await app.inject({
    method,
    url: `/api${url}`,
    headers: { ...(user ? { 'x-test-user': user } : {}) },
    ...(payload === undefined ? {} : { payload: payload as object }),
  });
  return {
    status: res.statusCode,
    body: res.body ? (res.json() as Body) : undefined,
  };
};
const create = (graph = full(), name = 'w', user = alice) =>
  call('POST', '/workflows', user, { name, graph });

beforeAll(async () => {
  pg = await new PostgreSqlContainer(IMAGE).start();
  await runMigrations(
    [
      {
        name: 'workflow',
        envPrefix: 'WORKFLOW',
        migrationsFolder: fileURLToPath(new URL('./db/migrations', import.meta.url)),
      },
    ],
    { env: { WORKFLOW_MIGRATION_DATABASE_URL: pg.getConnectionUri() }, log: () => {} },
  );
  db = drizzle({ connection: pg.getConnectionUri() }) as typeof db;
  const moduleRef = await Test.createTestingModule({
    imports: [
      AuthKitModule.forRoot({ imports: [StubAuthModule], authenticator: StubAuthenticator }),
    ],
    controllers: [WorkflowController],
    providers: [
      WorkflowRepository,
      WorkflowService,
      { provide: getDbToken('workflow'), useValue: db },
      { provide: CatalogueProvider, useClass: StubCatalogue },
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

beforeEach(() => {
  unavailable = new Set();
});

afterAll(async () => {
  await app?.close();
  await db?.$client.end();
  await pg?.stop();
});

describe('/api/workflows', () => {
  test('needs a session', async () => {
    expect((await call('GET', '/workflows', null)).status).toBe(401);
  });

  test('creates a workflow with a condition and four reactions and reads it back', async () => {
    const created = await create();
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ status: 'valid', enabled: false, version: 1, errors: [] });
    const read = await call('GET', `/workflows/${created.body!.id}`);
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({ name: 'w', graph: full() });
  });

  test.each([
    ['a merged branch', (n: Nodes) => (n.node_1!.else = 'node_3')],
    ['a nested condition', (n: Nodes) => (n.node_3 = { ...n.node_1!, then: 'node_4', else: null })],
    ['an undeclared reference', (n: Nodes) => (n.node_2!.params.text = '{{ trigger.nope }}')],
    ['a reference to a later node', (n: Nodes) => (n.node_2!.params.text = '{{ node_5.x }}')],
    ['an unknown ref', (n: Nodes) => (n.node_5!.ref = 'discord.nope')],
  ])('saves %s as a draft that cannot be enabled', async (_name, mutate) => {
    const created = await create(full(mutate));
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ status: 'draft' });
    expect(created.body!.errors.length).toBeGreaterThan(0);
    const refused = await call('PATCH', `/workflows/${created.body!.id}`, alice, { enabled: true });
    expect(refused.status).toBe(422);
    expect(refused.body).toMatchObject({ code: 'workflow_invalid' });
    expect(refused.body!.workflowErrors.length).toBeGreaterThan(0);
  });

  test('accepts an empty branch and enables it', async () => {
    const graph = full((n) => {
      n.node_1!.then = null;
      for (const id of ['node_2', 'node_3', 'node_4', 'node_5']) delete n[id];
    });
    const created = await create({ ...graph, nextNodeId: 6 });
    expect(created.body).toMatchObject({ status: 'valid' });
    const enabled = await call('PATCH', `/workflows/${created.body!.id}`, alice, { enabled: true });
    expect(enabled).toMatchObject({ status: 200, body: { enabled: true, status: 'valid' } });
  });

  test('stores node positions apart from the graph and returns them as saved (#246)', async () => {
    const plain = await create();
    expect(plain.body).toMatchObject({ layout: {} });
    const layout = { trigger: { x: 0, y: 0 }, node_1: { x: 280, y: -40.5 } };
    const created = await call('POST', '/workflows', alice, { name: 'w', graph: full(), layout });
    expect(created.status).toBe(201);
    // Positions change neither the status nor the errors.
    expect(created.body).toMatchObject({ layout, status: 'valid', errors: [] });
    const { id } = created.body!;
    expect((await call('GET', `/workflows/${id}`)).body).toMatchObject({ layout });

    // Positions of ids the graph does not have are not stored, own keys only.
    const moved = { node_2: { x: 1, y: 2 }, node_9: { x: 3, y: 4 }, constructor: { x: 5, y: 6 } };
    const saved = await call('PUT', `/workflows/${id}`, alice, {
      name: 'w',
      graph: full(),
      layout: moved,
      version: 1,
    });
    expect(saved.body!.layout).toEqual({ node_2: { x: 1, y: 2 } });
    expect((await call('GET', `/workflows/${id}`)).body!.layout).toEqual({
      node_2: { x: 1, y: 2 },
    });

    // A draft keeps its positions and its errors.
    const bad = full((n) => (n.node_2!.params.text = '{{ trigger.nope }}'));
    const draft = await call('POST', '/workflows', alice, { name: 'd', graph: bad, layout });
    expect(draft.body).toMatchObject({ status: 'draft', layout });
    const without = await create(bad);
    expect(draft.body!.errors).toEqual(without.body!.errors);

    const wrong = await call('POST', '/workflows', alice, {
      name: 'w',
      graph: full(),
      layout: { trigger: { x: 'a', y: 0 } },
    });
    expect(wrong.status).toBe(400);
  });

  test("hides another user's workflow: 404 on read, change, enable and delete", async () => {
    const { id } = (await create()).body!;
    const body = { name: 'x', graph: full(), version: 1 };
    for (const [method, url, payload] of [
      ['GET', `/workflows/${id}`],
      ['PUT', `/workflows/${id}`, body],
      ['PATCH', `/workflows/${id}`, { enabled: true }],
      ['DELETE', `/workflows/${id}`],
    ] as const) {
      const res = await call(method, url, bob, payload);
      expect([method, res.status, res.body?.code]).toEqual([method, 404, 'not_found']);
    }
    expect((await call('GET', `/workflows/${id}`)).status).toBe(200);
  });

  test('a stale version answers 409 workflow_stale, before validating', async () => {
    const { id } = (await create()).body!;
    const ok = await call('PUT', `/workflows/${id}`, alice, {
      name: 'v2',
      graph: full(),
      version: 1,
    });
    expect(ok.body).toMatchObject({ name: 'v2', version: 2 });
    const bad = full((n) => (n.node_2!.params.text = '{{ nope.x }}'));
    const stale = await call('PUT', `/workflows/${id}`, alice, {
      name: 'v3',
      graph: bad,
      version: 1,
    });
    expect(stale).toMatchObject({ status: 409, body: { code: 'workflow_stale' } });
  });

  test('an invalid save on an enabled workflow answers 422 and changes nothing', async () => {
    const { id } = (await create()).body!;
    await call('PATCH', `/workflows/${id}`, alice, { enabled: true });
    const bad = full((n) => (n.node_2!.params.text = '{{ trigger.nope }}'));
    const res = await call('PUT', `/workflows/${id}`, alice, { name: 'x', graph: bad, version: 1 });
    expect(res).toMatchObject({ status: 422, body: { code: 'workflow_invalid' } });
    expect((await call('GET', `/workflows/${id}`)).body).toMatchObject({
      name: 'w',
      version: 1,
      enabled: true,
      status: 'valid',
    });
  });

  test('refuses to enable a workflow that uses an unavailable service, but saves it', async () => {
    unavailable = new Set(['discord']);
    const created = await create();
    expect(created.body).toMatchObject({ status: 'valid' });
    const res = await call('PATCH', `/workflows/${created.body!.id}`, alice, { enabled: true });
    expect(res.status).toBe(422);
    expect(res.body!.workflowErrors[0]).toMatchObject({ code: 'service_unavailable' });
  });

  test('lists without the graph, hides deleted workflows and disables on delete', async () => {
    const { id } = (await create(full(), 'to-delete', bob)).body!;
    await call('PATCH', `/workflows/${id}`, bob, { enabled: true });
    expect((await call('DELETE', `/workflows/${id}`, bob)).status).toBe(204);
    const list = await call('GET', '/workflows', bob);
    expect(list.body).toEqual([]);
    expect((await call('GET', `/workflows/${id}`, bob)).status).toBe(404);
    await create(full(), 'kept', bob);
    const [row] = (await call('GET', '/workflows', bob)).body as unknown as Record<
      string,
      unknown
    >[];
    expect(row).not.toHaveProperty('graph');
    expect(row).toMatchObject({ name: 'kept' });
  });

  test('refuses the 101st live workflow with 409 workflow_limit', async () => {
    const user = '00000000-0000-4000-8000-0000000000c1';
    for (let i = 0; i < 100; i++) await create(full(), `w${i}`, user);
    const res = await create(full(), 'one too many', user);
    expect(res).toMatchObject({ status: 409, body: { code: 'workflow_limit' } });
  }, 60_000);

  test('validates the body: 400 for an empty name, an unknown field or a bad id', async () => {
    expect((await call('POST', '/workflows', alice, { name: ' ', graph: full() })).status).toBe(
      400,
    );
    expect(
      (await call('POST', '/workflows', alice, { name: 'x', graph: full(), extra: 1 })).status,
    ).toBe(400);
    expect((await call('GET', '/workflows/not-a-uuid')).status).toBe(400);
  });
});
