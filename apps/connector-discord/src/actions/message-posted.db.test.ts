// `pnpm test:db` (needs Docker): `discord.message_posted` through the kit's `handlePollTick`
// (ADR-0025), against this connector's migrated database and its runtime role.
import { fileURLToPath } from 'node:url';
import { handlePollTick, migrateConnector } from '@area/connector-kit';
import type { Message } from '@area/contracts';
import type { Db } from '@area/db';
import { startPostgres, type TestPostgres } from '@area/db/testing';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { db as connectorDb } from '../db/db.ts';
import { outbox, triggerCursors } from '../db/schema.ts';
import { snowflakeAt } from '../discord/params.ts';
import { answer, fakeDiscord, id } from '../test-support.ts';
import { MessagePosted } from './message-posted.ts';
import type { DiscordMessage, MessageCursor } from './messages.ts';

const migrationsFolder = fileURLToPath(new URL('../db/migrations', import.meta.url));
let pg: TestPostgres;
let db: Db;

beforeAll(async () => {
  pg = await startPostgres([connectorDb.name]);
  await migrateConnector({ db: connectorDb, migrationsFolder, env: pg.env(), log: () => {} });
  db = drizzle({
    connection: { connectionString: pg.url(connectorDb.name, 'runtime'), max: 5 },
  }) as unknown as Db;
}, 120_000);
afterAll(async () => {
  await (db as unknown as { $client: { end(): Promise<void> } } | undefined)?.$client.end();
  await pg?.stop();
});

const BOT = id(1);
const GUILD = id(2);
const CHANNEL = id(3);
const OTHER_CHANNEL = id(4);
const ALICE = { id: id(10), username: 'alice', global_name: 'Alice' };

/** When the workflow was enabled; messages are posted after it unless said otherwise. */
let enabledAt: Date;
/** A fake channel: `?after=` answers the next messages above it, newest first, like Discord. */
let posted: DiscordMessage[];
let nextId: bigint;
const post = (content: string, over: Partial<DiscordMessage> = {}) => {
  const message = {
    id: (nextId++).toString(),
    type: 0,
    content,
    timestamp: new Date().toISOString(),
    author: ALICE,
    ...over,
  };
  posted.push(message);
  posted.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
  return message;
};
/** A message posted before the workflow was enabled. */
const postBefore = (content: string) =>
  post(content, {
    id: (
      BigInt(snowflakeAt(new Date(enabledAt.getTime() - 60_000))) + BigInt(posted.length)
    ).toString(),
  });

let failWith: Response | undefined;
const { discord, calls } = fakeDiscord(({ url }) => {
  if (failWith) return failWith;
  const path = url.pathname.replace('/api/v10', '');
  if (path === '/users/@me') return answer(200, { id: BOT });
  if (path === `/channels/${CHANNEL}` || path === `/channels/${OTHER_CHANNEL}`) {
    return answer(200, { id: path.split('/')[2], guild_id: GUILD });
  }
  if (path.endsWith('/messages')) {
    const after = BigInt(url.searchParams.get('after') ?? '0');
    const limit = Number(url.searchParams.get('limit') ?? 50);
    const above = posted.filter((m) => BigInt(m.id) > after).slice(0, limit);
    return answer(200, above.reverse());
  }
  return answer(404, { code: 10003 });
});
const poll = new MessagePosted(discord).poll;

const tick = (triggerId: string, params: Record<string, string> = { channel: CHANNEL }) =>
  handlePollTick(
    db,
    {
      triggerId,
      userId: crypto.randomUUID(),
      action: 'discord.message_posted',
      params,
      enabledAt: enabledAt.toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    },
    { poll },
  );

const detected = async (triggerId: string) =>
  (await db.select().from(outbox))
    .map((row) => row.message as Message<'event.detected.v1'>)
    .filter((m) => m.type === 'event.detected' && m.payload.triggerId === triggerId)
    .map((m) => m.payload);
const keys = async (triggerId: string) => (await detected(triggerId)).map((e) => e.eventKey);

const rowOf = async (triggerId: string) =>
  (await db.select().from(triggerCursors).where(eq(triggerCursors.triggerId, triggerId)))[0];

beforeEach(() => {
  enabledAt = new Date(Date.now() - 1000);
  posted = [];
  // Real ids grow with time: these come after `enabledAt`.
  nextId = BigInt(snowflakeAt(new Date(Date.now() + 60_000)));
  failWith = undefined;
  calls.length = 0;
});

describe('discord.message_posted', () => {
  test('messages posted before the workflow was enabled never fire', async () => {
    const trigger = crypto.randomUUID();
    postBefore('old one');
    postBefore('old two');
    expect(await tick(trigger)).toEqual({ status: 'polled', emitted: 0 });
    expect(await keys(trigger)).toEqual([]);
    expect((await rowOf(trigger))!.cursor).toMatchObject({ channelId: CHANNEL, guildId: GUILD });
  });

  test('a new message gives exactly one event with the declared keys, and a replay none', async () => {
    const trigger = crypto.randomUUID();
    await tick(trigger);
    const message = post('hello team');
    await tick(trigger);
    await tick(trigger);

    const events = await detected(trigger);
    expect(events).toEqual([
      {
        triggerId: trigger,
        eventKey: `message:${message.id}`,
        data: {
          content: 'hello team',
          author: 'Alice',
          authorId: ALICE.id,
          messageId: message.id,
          url: `https://discord.com/channels/${GUILD}/${CHANNEL}/${message.id}`,
          postedAt: message.timestamp,
        },
      },
    ]);
    const { manifest } = await import('../manifest.ts');
    expect(Object.keys(events[0]!.data).sort()).toEqual(
      manifest.actions[0]!.outputs.map((o) => o.key).sort(),
    );
    expect(((await rowOf(trigger))!.cursor as MessageCursor).lastMessageId).toBe(message.id);
  });

  test("the bot's own messages and system messages never start a run", async () => {
    const trigger = crypto.randomUUID();
    post('bot answer', { author: { id: BOT, username: 'AREA' } });
    post('', { type: 7 }); // a member joined
    const reply = post('a reply', { type: 19 });
    await tick(trigger);
    expect(await keys(trigger)).toEqual([`message:${reply.id}`]);
  });

  test('with a prefix, only messages starting with it start a run', async () => {
    const trigger = crypto.randomUUID();
    const params = { channel: CHANNEL, prefix: '!bug' };
    const bug = post('!bug the login page crashes');
    post('no bug here, !bug later');
    const spaced = post('   !bug leading spaces');
    await tick(trigger, params);
    expect(await keys(trigger)).toEqual([`message:${bug.id}`, `message:${spaced.id}`]);
    // Filtered messages still move the cursor: they are not read again.
    expect(((await rowOf(trigger))!.cursor as MessageCursor).lastMessageId).toBe(spaced.id);
  });

  test('a burst is emitted 50 a tick, oldest first, and nothing is lost or repeated', async () => {
    const trigger = crypto.randomUUID();
    const sent = Array.from({ length: 130 }, (_, i) => post(`m${i}`));
    expect(await tick(trigger)).toEqual({ status: 'polled', emitted: 50 });
    expect(await tick(trigger)).toEqual({ status: 'polled', emitted: 50 });
    expect(await tick(trigger)).toEqual({ status: 'polled', emitted: 30 });
    expect(await keys(trigger)).toEqual(sent.map((m) => `message:${m.id}`));
  });

  test('a trigger moved to another channel starts over there, from enabledAt', async () => {
    const trigger = crypto.randomUUID();
    await tick(trigger);
    post('in the first channel');
    await tick(trigger, { channel: OTHER_CHANNEL });
    expect((await rowOf(trigger))!.cursor).toMatchObject({ channelId: OTHER_CHANNEL });
  });

  test('a Discord outage keeps the cursor; the next tick catches up', async () => {
    const trigger = crypto.randomUUID();
    await tick(trigger);
    const before = (await rowOf(trigger))!.cursor;
    post('posted during the outage');
    failWith = answer(503);
    expect(await tick(trigger)).toEqual({ status: 'failed', code: 'discord_unavailable' });
    expect((await rowOf(trigger))!.cursor).toEqual(before);
    failWith = undefined;
    await tick(trigger);
    expect(await keys(trigger)).toHaveLength(1);
  });

  test("a 429 pauses the trigger for Discord's retry_after", async () => {
    const trigger = crypto.randomUUID();
    await tick(trigger);
    failWith = answer(429, { retry_after: 120 });
    expect(await tick(trigger)).toEqual({ status: 'failed', code: 'rate_limited' });
    const { retryAfter } = (await rowOf(trigger))!;
    expect(retryAfter!.getTime()).toBeGreaterThan(Date.now() + 100_000);
    failWith = undefined;
    expect(await tick(trigger)).toEqual({ status: 'waiting' });
  });

  test('a channel that is not a Discord id fails without calling Discord', async () => {
    const trigger = crypto.randomUUID();
    expect(await tick(trigger, { channel: '#general' })).toEqual({
      status: 'failed',
      code: 'invalid_parameter',
    });
    expect(calls).toHaveLength(0);
  });
});
