// POST /api/catalog/nodes/{ref}/params/{key}/options (#170): the controller with core's global
// pipe, filter and auth guard; the catalogue and the broker are stubbed.
import 'reflect-metadata';
import { AUTHENTICATOR, AuthGuard } from '@area/auth-kit';
import type { Message, NodeDescriptor } from '@area/contracts';
import { MessagingClient } from '@area/messaging';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { ZodValidationPipe } from 'nestjs-zod';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { ProblemDetailsFilter } from '#modules/gateway/http/problem-details.filter.ts';
import { USER_THROTTLER } from '#modules/gateway/http/throttling.ts';
import { CatalogReader } from './catalog.reader.ts';
import { ParamOptionsController } from './param-options.controller.ts';

const text = (en: string) => ({ en });
const node: NodeDescriptor = {
  id: 'demo.posted',
  label: text('Posted'),
  description: text('A message is posted'),
  params: [
    { key: 'server', type: 'select', source: 'dynamic', label: text('Server') },
    {
      key: 'channel',
      type: 'select',
      source: 'dynamic',
      dependsOn: ['server'],
      label: text('Channel'),
    },
    { key: 'kind', type: 'select', options: [{ value: 'a', label: text('A') }], label: text('K') },
  ],
  outputs: [],
};

let available = true;
/** What core sent to the connector, and what the connector answers. */
const sent: { queue: string; payload: Message<'options.request.v1'>['payload'] }[] = [];
let answer: (payload: Message<'options.request.v1'>['payload']) => Promise<unknown>;

const reader = {
  node: async (ref: string) =>
    ref === node.id ? { kind: 'action', node, service: 'demo' } : undefined,
  isAvailable: async () => available,
};
const messaging = {
  request: async (queue: string, message: Message<'options.request.v1'>) => {
    sent.push({ queue, payload: message.payload });
    return { payload: await answer(message.payload) };
  },
};

let app: NestFastifyApplication;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    // core's budgets that this route overrides (IdentityModule registers the real ones).
    imports: [
      ThrottlerModule.forRoot({
        throttlers: [{ name: 'ip', ttl: 60_000, limit: 20 }, USER_THROTTLER],
        errorMessage: 'Too many attempts, try again later',
      }),
    ],
    controllers: [ParamOptionsController],
    providers: [
      { provide: CatalogReader, useValue: reader },
      { provide: MessagingClient, useValue: messaging },
      {
        provide: AUTHENTICATOR,
        useValue: {
          authenticate: async (headers: Record<string, unknown>) =>
            typeof headers['x-test-user'] === 'string' ? { userId: headers['x-test-user'] } : null,
        },
      },
      { provide: APP_GUARD, useClass: AuthGuard },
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
afterAll(() => app?.close());

beforeEach(() => {
  available = true;
  sent.length = 0;
  answer = async ({ userId, values }) => ({
    status: 'ok',
    options: [{ value: `${values['server'] ?? 'root'}:${userId}`, label: 'one' }],
  });
});

const post = (param: string, body: object, user: string | null = 'alice', ref = 'demo.posted') =>
  app.inject({
    method: 'POST',
    url: `/api/catalog/nodes/${ref}/params/${param}/options`,
    headers: user ? { 'x-test-user': user } : {},
    payload: body,
  });

test("the user's options, asked of the connector each time and never cached", async () => {
  const res = await post('channel', { values: { server: 's1', kind: 'a', other: 'x' } });
  expect(res.statusCode).toBe(200);
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.json()).toEqual({ options: [{ value: 's1:alice', label: 'one' }] });
  // Only the values it depends on leave core, with the user it is for.
  expect(sent).toEqual([
    {
      queue: 'connector.demo',
      payload: { userId: 'alice', node: 'demo.posted', param: 'channel', values: { server: 's1' } },
    },
  ]);

  // Another user, another answer; the same user again asks again.
  expect((await post('channel', { values: { server: 's1' } }, 'bob')).json()).toEqual({
    options: [{ value: 's1:bob', label: 'one' }],
  });
  await post('channel', { values: { server: 's1' } });
  expect(sent.map((s) => s.payload.userId)).toEqual(['alice', 'bob', 'alice']);
});

test('changing a value it depends on gives another list', async () => {
  const a = (await post('channel', { values: { server: 's1' } })).json();
  const b = (await post('channel', { values: { server: 's2' } })).json();
  expect(a).not.toEqual(b);
});

test('a parameter without dependencies needs no values', async () => {
  const res = await post('server', {});
  expect(res.statusCode).toBe(200);
  expect(sent[0]?.payload.values).toEqual({});
});

test('a missing dependency is refused before asking the connector', async () => {
  const res = await post('channel', { values: {} });
  expect(res.statusCode).toBe(400);
  expect(res.json()).toMatchObject({ code: 'dependency_missing' });
  expect(sent).toEqual([]);
});

test.each([
  ['an unknown node', 'channel', 'demo.nope'],
  ['an unknown parameter', 'nope', 'demo.posted'],
  ['a static select', 'kind', 'demo.posted'],
])('%s is not_found', async (_case, param, ref) => {
  const res = await post(param, {}, 'alice', ref);
  expect(res.statusCode).toBe(404);
  expect(res.json()).toMatchObject({ code: 'not_found' });
});

test.each([
  ['not_connected', 409, 'not_connected'],
  ['revoked', 409, 'connection_revoked'],
  ['unavailable', 503, 'service_unavailable'],
])('the connector answering %s gives %i %s', async (code, status, problem) => {
  answer = async () => ({ status: 'error', code });
  const res = await post('server', {});
  expect(res.statusCode).toBe(status);
  expect(res.json()).toMatchObject({ code: problem });
});

test('a connector that is down or silent gives 503 service_unavailable', async () => {
  available = false;
  expect((await post('server', {})).statusCode).toBe(503);
  expect(sent).toEqual([]); // known down: not even asked

  available = true;
  answer = async () => {
    throw new Error('Timeout has occurred');
  };
  const res = await post('server', {});
  expect(res.statusCode).toBe(503);
  expect(res.json()).toMatchObject({ code: 'service_unavailable' });
});

test('a session is required', async () => {
  expect((await post('server', {}, null)).statusCode).toBe(401);
});

test('more than 30 lists a minute for one user gets 429; other users are not affected', async () => {
  for (let i = 0; i < 30; i++) expect((await post('server', {}, 'carol')).statusCode).toBe(200);
  const limited = await post('server', {}, 'carol');
  expect(limited.statusCode).toBe(429);
  expect(limited.json()).toMatchObject({ code: 'too_many_requests' });
  expect(sent.filter((s) => s.payload.userId === 'carol')).toHaveLength(30);
  expect((await post('server', {}, 'dave')).statusCode).toBe(200);
});
