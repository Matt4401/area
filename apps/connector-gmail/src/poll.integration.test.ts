// gmail.email_received through handlePollTick (ADR-0025), against a real PostgreSQL migrated with
// this connector's own migrations and an in-memory mailbox standing in for the Gmail API.
import { fileURLToPath } from 'node:url';
import { handlePollTick, type PollTickOptions } from '@area/connector-kit';
import type { Message } from '@area/contracts';
import type { Db } from '@area/db';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { EmailReceived } from './actions/email-received.ts';
import { outbox, triggerCursors } from './db/schema.ts';
import { fakeMailbox } from './fake-mailbox.ts';
import { manifest } from './manifest.ts';
import { TEST_TOKEN } from './test-support.ts';

const migrationsFolder = fileURLToPath(new URL('./db/migrations', import.meta.url));
const T0 = new Date('2026-12-15T10:00:00.000Z');
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);

let pg: StartedPostgreSqlContainer;
let db: Db;

beforeAll(async () => {
  pg = await new PostgreSqlContainer('postgres:18.7-alpine3.24').start();
  db = drizzle({ connection: { connectionString: pg.getConnectionUri(), max: 5 } }) as Db;
  await migrate(db, { migrationsFolder });
}, 120_000);
afterAll(async () => {
  await (db as unknown as { $client: { end(): Promise<void> } }).$client.end();
  await pg.stop();
});

let mailbox: ReturnType<typeof fakeMailbox>;
let triggerId: string;
let options: PollTickOptions;
const tokens = {
  forUser: vi.fn(() => Promise.resolve(TEST_TOKEN)),
  reportRejected: vi.fn(() => Promise.resolve()),
};

beforeEach(() => {
  mailbox = fakeMailbox();
  triggerId = crypto.randomUUID();
  options = { poll: new EmailReceived(mailbox.api).poll, tokens, now: () => at(10) };
  vi.clearAllMocks();
});

const tick = (params = {}): Message<'poll.tick.v1'>['payload'] => ({
  triggerId,
  userId: crypto.randomUUID(),
  action: 'gmail.email_received',
  params,
  enabledAt: T0.toISOString(),
  expiresAt: at(3600).toISOString(),
});
const events = async () =>
  (await db.select().from(outbox))
    .map((row) => row.message as Message<'event.detected.v1'>)
    .filter((m) => m.type === 'event.detected' && m.payload.triggerId === triggerId)
    .map((m) => m.payload);
const cursor = async () =>
  (await db.select().from(triggerCursors).where(eq(triggerCursors.triggerId, triggerId)))[0]
    ?.cursor;

describe('gmail.email_received through handlePollTick', () => {
  test('the first poll publishes nothing and records the cursor', async () => {
    mailbox.deliver();
    expect(await handlePollTick(db, tick(), options)).toEqual({ status: 'polled', emitted: 0 });
    expect(await events()).toEqual([]);
    expect(await cursor()).toEqual({ label: 'INBOX', historyId: String(mailbox.historyId) });
  });

  test('a new email produces exactly one event.detected with the declared keys', async () => {
    await handlePollTick(db, tick(), options);
    const sent = mailbox.deliver({ text: 'Please call me back' });
    expect(await handlePollTick(db, tick(), options)).toEqual({ status: 'polled', emitted: 1 });
    const [event, ...rest] = await events();
    expect(rest).toEqual([]);
    expect(event!.eventKey).toBe(`message:${sent.id}`);
    const declared = manifest.actions[0]!.outputs.map((o) => o.key).sort();
    expect(Object.keys(event!.data).sort()).toEqual(declared);
  });

  test('replaying the same tick publishes nothing more, even from a rewound cursor', async () => {
    await handlePollTick(db, tick(), options);
    mailbox.deliver();
    const before = await cursor();
    await handlePollTick(db, tick(), options);
    await db
      .update(triggerCursors)
      .set({ cursor: before })
      .where(eq(triggerCursors.triggerId, triggerId));
    expect(await handlePollTick(db, tick(), options)).toEqual({ status: 'polled', emitted: 0 });
    expect(await events()).toHaveLength(1);
  });

  test('an email outside the chosen label starts nothing', async () => {
    const params = { label: 'Label_7' };
    await handlePollTick(db, tick(params), options);
    mailbox.deliver({ labelIds: ['INBOX'] });
    expect(await handlePollTick(db, tick(params), options)).toEqual({
      status: 'polled',
      emitted: 0,
    });
  });

  test('an expired history id resets the cursor without publishing old emails', async () => {
    await handlePollTick(db, tick(), options);
    mailbox.deliver();
    mailbox.state.expireBefore = mailbox.historyId;
    expect(await handlePollTick(db, tick(), options)).toEqual({ status: 'polled', emitted: 0 });
    expect(await cursor()).toEqual({ label: 'INBOX', historyId: String(mailbox.historyId) });
    const next = mailbox.deliver();
    await handlePollTick(db, tick(), options);
    expect((await events()).map((e) => e.eventKey)).toEqual([`message:${next.id}`]);
  });

  test('a rejected token is reported, and a rate limit pauses the trigger', async () => {
    await handlePollTick(db, tick(), options);
    const request = vi.spyOn(mailbox.api, 'request');
    const { GmailError } = await import('./gmail/api.ts');
    request.mockRejectedValueOnce(new GmailError('token_revoked', 'x', false, 401));
    expect(await handlePollTick(db, tick(), options)).toMatchObject({ status: 'no_token' });
    expect(tokens.reportRejected).toHaveBeenCalledOnce();

    request.mockRejectedValueOnce(new GmailError('rate_limited', 'x', true, 429, 60_000));
    expect(await handlePollTick(db, tick(), options)).toMatchObject({
      status: 'failed',
      code: 'rate_limited',
    });
    expect(await handlePollTick(db, tick(), options)).toEqual({ status: 'waiting' });
  });
});
