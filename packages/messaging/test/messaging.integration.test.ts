// Against a real RabbitMQ (Testcontainers), provisioned by the same
// broker-bootstrap image as Docker Compose: one service user, two work queues,
// each with retry queues and a dead-letter queue (ADR-0008).
import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { createConfigModule } from '@area/config';
import type { Message } from '@area/contracts';
import { Controller, type INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Ctx, Payload, RmqContext } from '@nestjs/microservices';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import amqp from 'amqplib';
import {
  GenericContainer,
  Network,
  type StartedNetwork,
  type StartedTestContainer,
  Wait,
} from 'testcontainers';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import {
  ATTEMPT_HEADER,
  brokerEnv,
  consumeQueues,
  ERROR_CODE_HEADER,
  ERROR_MESSAGE_HEADER,
  MessageFailure,
  MessagingClient,
  MessagingModule,
  OnMessage,
  OnRequest,
  QUEUE_HEADER,
} from '../src/index.ts';

const IMAGE = 'rabbitmq:4.4.1-management-alpine'; // same tag as compose.yaml
const bootstrapDir = fileURLToPath(new URL('../../../infra/rabbitmq', import.meta.url));
const ADMIN = { user: 'area-admin', password: 'admin-pw' };
const SVC_PASSWORD = 'svc-pw';
const WORK = 'test.work';
const RPC = 'test.rpc';
const DELAYS = [200, 400, 800];

let network: StartedNetwork;
let rabbit: StartedTestContainer;
let amqpUrl: (user: string, password: string) => string;

// --- What the handlers do, set per test -----------------------------------

type Seen = { id: string; at: number; redelivered: boolean; attempt: unknown };
let seen: Seen[] = [];
let onJob: (message: Message<'reaction.job.v1'>) => Promise<void> = async () => {};

@Controller()
class Handlers {
  @OnMessage(WORK, 'reaction.job.v1')
  async job(@Payload() message: Message<'reaction.job.v1'>, @Ctx() ctx: RmqContext) {
    const { fields, properties } = ctx.getMessage() as amqp.ConsumeMessage;
    seen.push({
      id: message.id,
      at: Date.now(),
      redelivered: fields.redelivered,
      attempt: properties.headers?.[ATTEMPT_HEADER],
    });
    await onJob(message);
  }

  @OnRequest(RPC, 'token.request.v1')
  token(@Payload() message: Message<'token.request.v1'>): Message<'token.reply.v1'> {
    if (message.payload.service === 'slow') return new Promise(() => {}) as never;
    return envelope('token.reply', {
      status: 'ok',
      accessToken: `token-for-${message.payload.userId}`,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
  }
}

/** Built after the env is set: the config module validates it when created. */
function appModule() {
  @Module({
    imports: [
      createConfigModule(z.object({ ...brokerEnv('SVC') })),
      MessagingModule.forRoot({ envPrefix: 'SVC', requestTimeoutMs: 1_000 }),
    ],
    controllers: [Handlers],
  })
  class AppModule {}
  return AppModule;
}

const apps: INestApplication[] = [];

async function startApp(): Promise<INestApplication> {
  vi.stubEnv('SVC_BROKER_URL', amqpUrl('svc', SVC_PASSWORD));
  const app = await NestFactory.create(appModule(), new FastifyAdapter(), {
    logger: false,
    abortOnError: false,
  });
  consumeQueues(app, 'SVC', [{ queue: WORK, prefetchCount: 1 }, { queue: RPC }]);
  await app.startAllMicroservices();
  await app.init();
  apps.push(app);
  return app;
}

// --- Helpers ------------------------------------------------------------

function envelope<T extends string>(type: T, payload: unknown) {
  return {
    id: crypto.randomUUID(),
    type,
    version: 1,
    occurredAt: new Date().toISOString(),
    payload,
  } as never;
}

const job = (): Message<'reaction.job.v1'> =>
  envelope('reaction.job', {
    runId: crypto.randomUUID(),
    nodeId: 'node_1',
    userId: crypto.randomUUID(),
    reaction: 'discord.send_message',
    params: { text: 'hi' },
  });

/** Waits until `check` returns a truthy value. */
async function until<T>(check: () => T | Promise<T>, ms = 10_000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value as NonNullable<T>;
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Reads (and removes) every message of a queue, as the administrator. */
async function drain(queue: string): Promise<amqp.GetMessage[]> {
  const conn = await amqp.connect(amqpUrl(ADMIN.user, ADMIN.password));
  try {
    const ch = await conn.createChannel();
    const out: amqp.GetMessage[] = [];
    for (
      let m = await ch.get(queue, { noAck: true });
      m;
      m = await ch.get(queue, { noAck: true })
    ) {
      out.push(m);
    }
    return out;
  } finally {
    await conn.close();
  }
}

/** Publishes a raw body to a queue, as the administrator. */
async function publishRaw(queue: string, body: unknown): Promise<void> {
  const conn = await amqp.connect(amqpUrl(ADMIN.user, ADMIN.password));
  const ch = await conn.createConfirmChannel();
  ch.sendToQueue(queue, Buffer.from(JSON.stringify(body)), { persistent: true });
  await ch.waitForConfirms();
  await conn.close();
}

// --- Setup ---------------------------------------------------------------

beforeAll(async () => {
  network = await new Network().start();
  rabbit = await new GenericContainer(IMAGE)
    .withNetwork(network)
    .withNetworkAliases('rabbitmq')
    .withHostname('rabbitmq')
    .withEnvironment({ RABBITMQ_DEFAULT_USER: ADMIN.user, RABBITMQ_DEFAULT_PASS: ADMIN.password })
    .withExposedPorts(5672)
    .withWaitStrategy(Wait.forLogMessage(/Server startup complete/))
    .start();
  amqpUrl = (user, password) =>
    `amqp://${user}:${password}@${rabbit.getHost()}:${rabbit.getMappedPort(5672)}/area`;

  const bootstrap = await GenericContainer.fromDockerfile(bootstrapDir).build(
    'area/broker-bootstrap:test',
    { deleteOnExit: false },
  );
  await bootstrap
    .withNetwork(network)
    .withEnvironment({
      RABBITMQ_ADMIN_PASSWORD: ADMIN.password,
      AREA_BROKER_USERS: 'svc',
      SVC_BROKER_PASSWORD: SVC_PASSWORD,
      SVC_BROKER_QUEUES: `${WORK} ${RPC}`,
      BROKER_RETRY_DELAYS_MS: DELAYS.join(' '),
    })
    .withWaitStrategy(Wait.forOneShotStartup())
    .start();
});

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  vi.unstubAllEnvs();
  seen = [];
  onJob = async () => {};
  await drain(`${WORK}.dlq`);
});

afterAll(async () => {
  await rabbit?.stop();
  await network?.stop();
});

// --- Tests ---------------------------------------------------------------

describe('delivery', () => {
  test('a handled message is acked once and not delivered again', async () => {
    const app = await startApp();
    const message = job();
    await app.get(MessagingClient).publish(WORK, message);

    await until(() => seen.length === 1);
    await new Promise((resolve) => setTimeout(resolve, 300));
    // An unacked message would go back to the queue once its consumer is gone.
    await app.close();
    apps.splice(apps.indexOf(app), 1);
    expect(seen.map((s) => s.id)).toEqual([message.id]);
    expect(await drain(WORK)).toEqual([]);
  });

  test('a consumer stopped during a handler loses nothing: the next one gets the message', async () => {
    let release!: () => void;
    onJob = () => new Promise((resolve) => (release = resolve));
    const first = await startApp();
    const message = job();
    await first.get(MessagingClient).publish(WORK, message);
    await until(() => seen.length === 1);

    // The handler never finished: closing drops the connection, unacked.
    await first.close();
    apps.splice(apps.indexOf(first), 1);
    release();

    onJob = async () => {};
    await startApp();
    const again = await until(() => seen.find((s, i) => i > 0 && s.id === message.id));
    expect(again.redelivered).toBe(true);
  });

  test('a retryable failure is retried 3 times with growing delays, then dead-lettered', async () => {
    onJob = async () => {
      throw new MessageFailure('upstream_unavailable', 'Discord answered 503', { retryable: true });
    };
    const app = await startApp();
    const message = job();
    await app.get(MessagingClient).publish(WORK, message);

    const dead = await until(async () => (await drain(`${WORK}.dlq`))[0], 15_000);
    expect(seen.map((s) => s.attempt)).toEqual([undefined, 1, 2, 3]);
    const gaps = seen.slice(1).map((s, i) => s.at - seen[i]!.at);
    gaps.forEach((gap, i) => expect(gap).toBeGreaterThanOrEqual(DELAYS[i]! - 50));

    expect(dead.properties.headers).toMatchObject({
      [ERROR_CODE_HEADER]: 'upstream_unavailable',
      [ERROR_MESSAGE_HEADER]: 'Discord answered 503',
      [QUEUE_HEADER]: WORK,
      [ATTEMPT_HEADER]: 3,
    });
    expect(JSON.parse(dead.content.toString())).toEqual({
      pattern: 'reaction.job.v1',
      data: message,
    });
  });

  test('a permanent failure is dead-lettered at once', async () => {
    onJob = async () => {
      throw new MessageFailure('missing_key', 'trigger.title is missing', { retryable: false });
    };
    const app = await startApp();
    await app.get(MessagingClient).publish(WORK, job());

    const dead = await until(async () => (await drain(`${WORK}.dlq`))[0]);
    expect(seen).toHaveLength(1);
    expect(dead.properties.headers?.[ERROR_CODE_HEADER]).toBe('missing_key');
  });

  test('an unexpected error carries a generic code, never its stack trace', async () => {
    onJob = async () => {
      throw new Error('secret detail at /srv/app/handler.ts:42');
    };
    const app = await startApp();
    await app.get(MessagingClient).publish(WORK, job());

    const dead = await until(async () => (await drain(`${WORK}.dlq`))[0], 15_000);
    expect(dead.properties.headers?.[ERROR_CODE_HEADER]).toBe('unexpected');
    expect(JSON.stringify(dead)).not.toMatch(/secret detail|handler\.ts|\n\s+at /);
  });

  test('a message that fails validation is dead-lettered at once, and the queue keeps flowing', async () => {
    await startApp();
    const bad = { ...job(), payload: { runId: 'not-a-uuid' } };
    await publishRaw(WORK, { pattern: 'reaction.job.v1', data: bad });
    const good = job();
    await publishRaw(WORK, { pattern: 'reaction.job.v1', data: good });

    const dead = await until(async () => (await drain(`${WORK}.dlq`))[0]);
    expect(dead.properties.headers?.[ERROR_CODE_HEADER]).toBe('invalid_message');
    await until(() => seen.some((s) => s.id === good.id));
    expect(seen.map((s) => s.id)).toEqual([good.id]);
  });

  test('a message with no handler on this queue is dead-lettered by the broker', async () => {
    await startApp();
    await publishRaw(WORK, { pattern: 'poll.tick.v1', data: {} });
    const dead = await until(async () => (await drain(`${WORK}.dlq`))[0]);
    expect(dead.properties.headers?.['x-death']).toBeDefined();
    expect(seen).toEqual([]);
  });
});

describe('client', () => {
  test('publish refuses a message that does not match its schema', async () => {
    const app = await startApp();
    const bad = { ...job(), payload: { accessToken: 'x' } } as never;
    await expect(app.get(MessagingClient).publish(WORK, bad)).rejects.toThrow(/invalid/);
  });

  test('a request gets its validated reply over direct reply-to', async () => {
    const app = await startApp();
    const userId = crypto.randomUUID();
    const reply = await app
      .get(MessagingClient)
      .request(RPC, envelope('token.request', { userId, service: 'github' }), 'token.reply.v1');
    expect(reply.payload).toMatchObject({ status: 'ok', accessToken: `token-for-${userId}` });
    // Nothing of the reply was stored in a queue.
    expect(await drain(RPC)).toEqual([]);
  });

  test('a request nobody answers in time rejects', async () => {
    const app = await startApp();
    const request = envelope('token.request', { userId: crypto.randomUUID(), service: 'slow' });
    await expect(app.get(MessagingClient).request(RPC, request, 'token.reply.v1')).rejects.toThrow(
      /Timeout/i,
    );
  });

  test('the health indicator follows the broker going down and coming back', async () => {
    const client = (await startApp()).get(MessagingClient);
    await until(() => client.isConnected());

    await rabbit.exec(['rabbitmqctl', 'stop_app']);
    await until(() => !client.isConnected());
    await rabbit.exec(['rabbitmqctl', 'start_app']);
    await until(() => client.isConnected(), 30_000);
  });
});
