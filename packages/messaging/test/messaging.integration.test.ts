// Against a real RabbitMQ (Testcontainers), provisioned by the same
// broker-bootstrap image as Docker Compose: one service user, two work queues,
// each with retry queues and a dead-letter queue (ADR-0008).
import 'reflect-metadata';
import { createConfigModule } from '@area/config';
import type { Message } from '@area/contracts';
import { Controller, type INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Ctx, Payload, RmqContext } from '@nestjs/microservices';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type amqp from 'amqplib';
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
  PUBLISHER_HEADER,
  QUEUE_HEADER,
} from '../src/index.ts';
import { envelope, startBroker, type TestBroker, until } from './broker.ts';

const SVC_PASSWORD = 'svc-pw';
const WORK = 'test.work';
const RPC = 'test.rpc';
const DELAYS = [200, 400, 800];

let broker: TestBroker;

// --- What the handlers do, set per test -----------------------------------

type Seen = {
  id: string;
  at: number;
  redelivered: boolean;
  attempt: unknown;
  publisher: string | undefined;
};
let seen: Seen[] = [];
/** Broker user of each token request, as the responder sees it. */
const requesters: (string | undefined)[] = [];
let onJob: (message: Message<'reaction.job.v1'>) => Promise<void> = async () => {};

@Controller()
class Handlers {
  constructor(private readonly client: MessagingClient) {}

  @OnMessage(WORK, 'reaction.job.v1')
  async job(@Payload() message: Message<'reaction.job.v1'>, @Ctx() ctx: RmqContext) {
    const { fields, properties } = ctx.getMessage() as amqp.ConsumeMessage;
    seen.push({
      id: message.id,
      at: Date.now(),
      redelivered: fields.redelivered,
      attempt: properties.headers?.[ATTEMPT_HEADER],
      publisher: this.client.publisherOf({ properties }),
    });
    await onJob(message);
  }

  @OnRequest(RPC, 'token.request.v1')
  token(
    @Payload() message: Message<'token.request.v1'>,
    @Ctx() ctx: RmqContext,
  ): Message<'token.reply.v1'> {
    if (message.payload.service === 'slow') return new Promise(() => {}) as never;
    requesters.push(this.client.publisherOf(ctx.getMessage() as amqp.ConsumeMessage));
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
  vi.stubEnv('SVC_BROKER_URL', broker.url('svc', SVC_PASSWORD));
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

const job = (): Message<'reaction.job.v1'> =>
  envelope('reaction.job', {
    runId: crypto.randomUUID(),
    attempt: 1,
    try: 1,
    nodeId: 'node_1',
    userId: crypto.randomUUID(),
    reaction: 'discord.send_message',
    params: { text: 'hi' },
  });

// --- Setup ---------------------------------------------------------------

beforeAll(async () => {
  broker = await startBroker({
    user: 'svc',
    password: SVC_PASSWORD,
    queues: [WORK, RPC],
    retryDelaysMs: DELAYS,
  });
});

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  vi.unstubAllEnvs();
  seen = [];
  onJob = async () => {};
  await broker.drain(`${WORK}.dlq`);
});

afterAll(async () => {
  await broker?.stop();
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
    expect(await broker.drain(WORK)).toEqual([]);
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

    const dead = await until(async () => (await broker.drain(`${WORK}.dlq`))[0], 15_000);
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

  test('the publisher RabbitMQ verified survives a retry', async () => {
    await startApp();
    let failed = false;
    onJob = async () => {
      if (failed) return;
      failed = true;
      throw new MessageFailure('upstream_unavailable', 'try again', { retryable: true });
    };
    const message = job();
    await broker.publishRaw(
      WORK,
      { pattern: 'reaction.job.v1', data: message },
      {
        userId: 'area-admin',
      },
    );
    await until(() => seen.length === 2);
    expect(seen.map((s) => s.publisher)).toEqual(['area-admin', 'area-admin']);
  });

  test('a forged publisher header is ignored, and a forged user-id refused', async () => {
    await startApp();
    const message = job();
    await broker.publishRaw(
      WORK,
      { pattern: 'reaction.job.v1', data: message },
      {
        userId: 'area-admin',
        headers: { [PUBLISHER_HEADER]: 'connector-github' },
      },
    );
    await until(() => seen.length === 1);
    expect(seen[0]?.publisher).toBe('area-admin');

    // RabbitMQ closes the channel of a user-id that is not the connection's user.
    await expect(
      broker.publishRaw(WORK, { pattern: 'reaction.job.v1', data: job() }, { userId: 'svc' }),
    ).rejects.toThrow();
  });

  test('a message published without a user-id has no publisher', async () => {
    await startApp();
    await broker.publishRaw(WORK, { pattern: 'reaction.job.v1', data: job() });
    await until(() => seen.length === 1);
    expect(seen[0]?.publisher).toBeUndefined();
  });

  test('a permanent failure is dead-lettered at once', async () => {
    onJob = async () => {
      throw new MessageFailure('missing_key', 'trigger.title is missing', { retryable: false });
    };
    const app = await startApp();
    await app.get(MessagingClient).publish(WORK, job());

    const dead = await until(async () => (await broker.drain(`${WORK}.dlq`))[0]);
    expect(seen).toHaveLength(1);
    expect(dead.properties.headers?.[ERROR_CODE_HEADER]).toBe('missing_key');
  });

  test('an unexpected error carries a generic code, never its stack trace', async () => {
    onJob = async () => {
      throw new Error('secret detail at /srv/app/handler.ts:42');
    };
    const app = await startApp();
    await app.get(MessagingClient).publish(WORK, job());

    const dead = await until(async () => (await broker.drain(`${WORK}.dlq`))[0], 15_000);
    expect(dead.properties.headers?.[ERROR_CODE_HEADER]).toBe('unexpected');
    expect(JSON.stringify(dead)).not.toMatch(/secret detail|handler\.ts|\n\s+at /);
  });

  test('a message that fails validation is dead-lettered at once, and the queue keeps flowing', async () => {
    await startApp();
    const bad = { ...job(), payload: { runId: 'not-a-uuid' } };
    await broker.publishRaw(WORK, { pattern: 'reaction.job.v1', data: bad });
    const good = job();
    await broker.publishRaw(WORK, { pattern: 'reaction.job.v1', data: good });

    const dead = await until(async () => (await broker.drain(`${WORK}.dlq`))[0]);
    expect(dead.properties.headers?.[ERROR_CODE_HEADER]).toBe('invalid_message');
    await until(() => seen.some((s) => s.id === good.id));
    expect(seen.map((s) => s.id)).toEqual([good.id]);
  });

  test('a message with no handler on this queue is dead-lettered by the broker', async () => {
    await startApp();
    await broker.publishRaw(WORK, { pattern: 'poll.tick.v1', data: {} });
    const dead = await until(async () => (await broker.drain(`${WORK}.dlq`))[0]);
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
    // The responder knows who asked, as RabbitMQ verified it (credentials checks it, ADR-0023).
    expect(requesters.at(-1)).toBe(app.get(MessagingClient).user);
    // Nothing of the reply was stored in a queue.
    expect(await broker.drain(RPC)).toEqual([]);
  });

  test('a request nobody answers in time rejects', async () => {
    const app = await startApp();
    const request = envelope('token.request', { userId: crypto.randomUUID(), service: 'slow' });
    await expect(app.get(MessagingClient).request(RPC, request, 'token.reply.v1')).rejects.toThrow(
      /Timeout/i,
    );
  });

  test('a channel that fails to reopen after a reconnect is logged, never thrown', async () => {
    const client = (await startApp()).get(MessagingClient);
    // What amqp-connection-manager emits when the broker closes the connection
    // while the channel reopens (#182).
    const channel = (client as unknown as { channel: NodeJS.EventEmitter }).channel;
    expect(() => channel.emit('error', new Error('Channel ended'))).not.toThrow();
  });

  test('the health indicator follows the broker going down and coming back', async () => {
    const client = (await startApp()).get(MessagingClient);
    await until(() => client.isConnected());

    await broker.container.exec(['rabbitmqctl', 'stop_app']);
    await until(() => !client.isConnected());
    await broker.container.exec(['rabbitmqctl', 'start_app']);
    await until(() => client.isConnected(), 30_000);
  });
});
