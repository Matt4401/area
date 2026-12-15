// Outbox, relay and inbox against a real PostgreSQL and RabbitMQ
// (Testcontainers). The schema is migrated from a fixture service whose
// migration drizzle-kit generated from the exported table fragments.
import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import type { Message } from '@area/contracts';
import type { Db } from '@area/db';
import { startPostgres, type TestPostgres } from '@area/db/testing';
import { count, isNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import {
  deadLetterQueue,
  enqueue,
  handleOnce,
  MessagingClient,
  OutboxRelay,
  retryQueue,
} from '../src/index.ts';
import { envelope, startBroker, type TestBroker, until } from './broker.ts';
import { events, outbox, processedMessages } from './fixtures/service/schema.ts';

const migrationsFolder = fileURLToPath(new URL('./fixtures/service/migrations', import.meta.url));
const QUEUE = 'test.engine';

let pg: TestPostgres;
let broker: TestBroker;
let db: Db;
let pool: ReturnType<typeof drizzle>['$client'];
let client: MessagingClient;

const detected = (key: string): Message<'event.detected.v1'> =>
  envelope('event.detected', { triggerId: crypto.randomUUID(), eventKey: key, data: { key } });

/** What a service does: record the event and its message in one transaction. */
const recordEvent = (key: string, message = detected(key)) =>
  db.transaction(async (tx) => {
    await tx.insert(events).values({ key });
    await enqueue(tx, QUEUE, message);
    return message;
  });

const ids = (messages: { content: Buffer }[]) =>
  messages.map((m) => (JSON.parse(m.content.toString()) as { data: { id: string } }).data.id);

beforeAll(async () => {
  [pg, broker] = await Promise.all([
    startPostgres(), // superuser only: the fixture migration owns its tables
    startBroker({ user: 'svc', password: 'svc-pw', queues: [QUEUE] }),
  ]);
  const raw = drizzle({ connection: { connectionString: pg.superuserUrl, max: 10 } });
  pool = raw.$client;
  db = raw as Db;
  await migrate(db, { migrationsFolder });
  client = new MessagingClient(broker.url('svc', 'svc-pw'), {
    requestTimeoutMs: 1_000,
    publishTimeoutMs: 5_000,
  });
});

afterEach(async () => {
  await db.execute(sql`truncate ${outbox}, ${processedMessages}, ${events}`);
  await broker.drain(QUEUE);
});

afterAll(async () => {
  await client?.onModuleDestroy();
  await pool?.end();
  await Promise.all([pg?.stop(), broker?.stop()]);
});

describe('outbox', () => {
  test('the drizzle-kit migration creates the outbox and inbox tables', async () => {
    const tables = await pool.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public'",
    );
    expect(tables.rows.map((r) => r.table_name)).toEqual(
      expect.arrayContaining(['events', 'outbox', 'processed_messages']),
    );
  });

  test('a message committed with its change is delivered after a crash before the publish', async () => {
    // The service commits, then dies before anything is published.
    const message = await recordEvent('issue:1');
    expect(await broker.drain(QUEUE)).toEqual([]);

    // Back up: its relay finds the row and publishes it.
    const relay = new OutboxRelay(db, client, { intervalMs: 50 });
    relay.start();
    try {
      const delivered = await until(async () => {
        const got = await broker.drain(QUEUE);
        return got.length > 0 ? got : undefined;
      });
      expect(ids(delivered)).toEqual([message.id]);
      // The broker has the message before the relay commits the row as sent.
      const sent = await until(async () => (await db.select().from(outbox))[0]?.sentAt);
      expect(sent).toBeInstanceOf(Date);
    } finally {
      await relay.stop();
    }
  });

  test('a job the engine sends to a retry queue comes back to the work queue; a dead letter stays put', async () => {
    const job = (key: string): Message<'reaction.job.v1'> =>
      envelope('reaction.job', {
        runId: crypto.randomUUID(),
        attempt: 1,
        try: 2,
        nodeId: 'node_2',
        userId: crypto.randomUUID(),
        reaction: 'discord.send_message',
        params: { text: key },
      });
    const retried = job('retry');
    const dead = job('dead');
    await db.transaction(async (tx) => {
      await enqueue(tx, retryQueue(QUEUE, 1), retried);
      await enqueue(tx, deadLetterQueue(QUEUE), dead);
    });
    const relay = new OutboxRelay(db, client, { intervalMs: 50 });
    relay.start();
    try {
      const back = await until(async () => {
        const got = await broker.drain(QUEUE);
        return got.length > 0 ? got : undefined;
      });
      const bodyIds = (got: { content: Buffer }[]) =>
        got.map((m) => (JSON.parse(m.content.toString()) as { data: { id: string } }).data.id);
      expect(bodyIds(back)).toEqual([retried.id]);
      expect(bodyIds(await broker.drain(deadLetterQueue(QUEUE)))).toEqual([dead.id]);
    } finally {
      await relay.stop();
    }
  });

  test('a rolled back change leaves no message behind', async () => {
    await expect(
      db.transaction(async (tx) => {
        await enqueue(tx, QUEUE, detected('issue:2'));
        throw new Error('the change failed');
      }),
    ).rejects.toThrow('the change failed');
    expect(await db.select().from(outbox)).toEqual([]);
  });

  test('two relays never publish the same row twice', async () => {
    const sent = await Promise.all(Array.from({ length: 60 }, (_, i) => recordEvent(`issue:${i}`)));
    const a = new OutboxRelay(db, client, { batchSize: 5 });
    const b = new OutboxRelay(db, client, { batchSize: 5 });
    const drainAll = async (relay: OutboxRelay) => {
      while ((await relay.relayOnce()) > 0);
    };
    await Promise.all([drainAll(a), drainAll(b), drainAll(a), drainAll(b)]);

    const delivered = ids(
      await until(async () => {
        const got = await broker.drain(QUEUE);
        return got.length >= 60 ? got : undefined;
      }),
    );
    expect(delivered).toHaveLength(60);
    expect(new Set(delivered)).toEqual(new Set(sent.map((m) => m.id)));
    const [left] = await db.select({ n: count() }).from(outbox).where(isNull(outbox.sentAt));
    expect(left?.n).toBe(0);
  });

  test('the token RPC and invalid messages never enter the outbox', async () => {
    const request = envelope('token.request', { userId: crypto.randomUUID(), service: 'github' });
    await expect(db.transaction((tx) => enqueue(tx, QUEUE, request))).rejects.toThrow(
      /never goes through the outbox/,
    );
    const smuggled = { ...detected('x'), payload: { accessToken: 'gho_secret' } } as never;
    await expect(db.transaction((tx) => enqueue(tx, QUEUE, smuggled))).rejects.toThrow(/invalid/);
    const stored = await pool.query('select message::text as m from outbox');
    expect(JSON.stringify(stored.rows)).not.toMatch(/token/i);
  });

  test('sent rows and inbox ids are purged after the retention', async () => {
    await recordEvent('old');
    const relay = new OutboxRelay(db, client, { retentionMs: 1 });
    await relay.relayOnce();
    await db.insert(processedMessages).values({ messageId: crypto.randomUUID() });
    await new Promise((resolve) => setTimeout(resolve, 10));
    await relay.purge();
    expect(await db.select().from(outbox)).toEqual([]);
    expect(await db.select().from(processedMessages)).toEqual([]);
  });
});

describe('inbox', () => {
  test('a message delivered twice is processed once', async () => {
    const message = detected('issue:7');
    let runs = 0;
    const consume = () =>
      db.transaction((tx) =>
        handleOnce(tx, message, async () => {
          runs++;
        }),
      );
    expect(await consume()).toBe(true);
    expect(await consume()).toBe(false);
    expect(runs).toBe(1);
  });

  test('a failed processing leaves the message unprocessed, so its redelivery runs it', async () => {
    const message = detected('issue:8');
    await expect(
      db.transaction((tx) =>
        handleOnce(tx, message, async () => {
          throw new Error('handler failed');
        }),
      ),
    ).rejects.toThrow('handler failed');
    expect(await db.transaction((tx) => handleOnce(tx, message, async () => {}))).toBe(true);
  });

  test('a relay crash after publishing republishes, and the inbox absorbs the duplicate', async () => {
    const message = await recordEvent('issue:9');
    // The relay publishes, then dies before its transaction commits.
    await client.publish(QUEUE, message);
    // On restart the row is still unsent: it goes out again.
    await new OutboxRelay(db, client).relayOnce();

    const delivered = await until(async () => {
      const got = await broker.drain(QUEUE);
      return got.length >= 2 ? got : undefined;
    });
    expect(ids(delivered)).toEqual([message.id, message.id]);

    let runs = 0;
    for (const copy of ids(delivered)) {
      await db.transaction((tx) => handleOnce(tx, { id: copy }, async () => void runs++));
    }
    expect(runs).toBe(1);
  });
});
