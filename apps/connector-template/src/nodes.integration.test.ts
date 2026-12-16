// The path of a message through the whole connector (#264): the kit routes it to the node's handler
// and writes the answer in the outbox, in a real PostgreSQL with this connector's migrations.
import { fileURLToPath } from 'node:url';
import { type INestApplication, Injectable, Module } from '@nestjs/common';

import {
  ActionHandler,
  createConnectorApp,
  NodeRunner,
  type PollFunction,
  ReactionError,
  type ReactionFunction,
  ReactionHandler,
} from '@area/connector-kit';
import type { Message } from '@area/contracts';
import { type Db, getDbToken } from '@area/db';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { connector } from './connector.ts';
import { outbox } from './db/schema.ts';

const node = (id: string) => ({
  id,
  label: { en: id },
  description: { en: id },
  params: [],
  outputs: [],
});

@Injectable()
class DemoNodes {
  @ActionHandler('demo.posted')
  readonly posted: PollFunction = async () => ({
    events: [
      { key: 'post:1', data: { title: 'First' } },
      { key: 'post:2', data: { title: 'Second' } },
    ],
    cursor: 2,
  });

  @ReactionHandler('demo.send')
  readonly send: ReactionFunction = async ({ params }) => {
    if (params.to === undefined) throw new ReactionError('invalid_parameter', 'to is required');
    return { sentTo: params.to };
  };
}
@Module({ providers: [DemoNodes] })
class DemoModule {}

let pg: StartedPostgreSqlContainer;
let app: INestApplication;

beforeAll(async () => {
  pg = await new PostgreSqlContainer('postgres:18.7-alpine3.24').start();
  const owner = drizzle({ connection: pg.getConnectionUri() });
  await migrate(owner, {
    migrationsFolder: fileURLToPath(new URL('./db/migrations', import.meta.url)),
  });
  await owner.$client.end();
  vi.stubEnv('CONNECTOR_TEMPLATE_DATABASE_URL', pg.getConnectionUri());
  // Unreachable on purpose: the answers stay in the outbox.
  vi.stubEnv('CONNECTOR_TEMPLATE_BROKER_URL', 'amqp://connector-template:pw@127.0.0.1:1/area');
  vi.stubEnv('LOG_LEVEL', 'fatal');
  app = await createConnectorApp({
    ...connector,
    manifest: {
      ...connector.manifest,
      name: 'demo',
      actions: [node('demo.posted')],
      reactions: [node('demo.send')],
    },
    imports: [DemoModule],
    config: { ignoreEnvFile: true },
  });
  await app.init();
}, 120_000);
afterAll(async () => {
  await app?.close();
  await pg?.stop();
  vi.unstubAllEnvs();
  // Closing can take 5 s: the relay may be waiting for the broker that is not there.
}, 30_000);

const sent = async () =>
  (await app.get<Db>(getDbToken(connector.db.name), { strict: false }).select().from(outbox)).map(
    (row) => row.message as Message<'event.detected.v1'> | Message<'job.result.v1'>,
  );
const job = (reaction: string, params = {}) => ({
  runId: crypto.randomUUID(),
  attempt: 2,
  try: 3,
  nodeId: 'node_1',
  userId: 'user_1',
  reaction,
  params,
});
async function resultOf(reaction: string, params = {}) {
  const j = job(reaction, params);
  await app.get(NodeRunner).react(j);
  const results = (await sent()).filter(
    (m) => m.type === 'job.result' && m.payload.runId === j.runId,
  );
  expect(results).toHaveLength(1);
  return results[0]!.payload;
}

test('a poll tick writes one event.detected per event its Action returned', async () => {
  const triggerId = crypto.randomUUID();
  await app.get(NodeRunner).poll({
    triggerId,
    userId: crypto.randomUUID(),
    action: 'demo.posted',
    params: {},
    enabledAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  const events = (await sent()).filter((m) => m.type === 'event.detected');
  expect(events.map((m) => m.payload)).toEqual([
    { triggerId, eventKey: 'post:1', data: { title: 'First' } },
    { triggerId, eventKey: 'post:2', data: { title: 'Second' } },
  ]);
});

test('a job writes one job.result, succeeded or failed, with its attempt and try', async () => {
  expect(await resultOf('demo.send', { to: 'bob' })).toMatchObject({
    status: 'succeeded',
    attempt: 2,
    try: 3,
    data: { sentTo: 'bob' },
  });
  expect(await resultOf('demo.send')).toMatchObject({
    status: 'failed',
    attempt: 2,
    try: 3,
    error: { code: 'invalid_parameter', retryable: false },
  });
});

test('a job for an unknown REAction fails as unknown_reaction, not retryable', async () => {
  for (const unknown of ['demo.nope', 'demo.posted', 'constructor']) {
    expect(await resultOf(unknown), unknown).toMatchObject({
      status: 'failed',
      error: { code: 'unknown_reaction', retryable: false },
    });
  }
});
