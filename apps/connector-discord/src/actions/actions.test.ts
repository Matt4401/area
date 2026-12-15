// The Actions' poll functions against a fake Discord. `message-posted.db.test.ts` covers the
// kit's side: one event per key, the stored cursor, resets and pauses.
import { beforeEach, describe, expect, test } from 'vitest';
import { PollError, type PollFunction, type PollResult } from '@area/connector-kit';
import { snowflakeAt } from '../discord/params.ts';
import { manifest } from '../manifest.ts';
import { answer, fakeDiscord, id } from '../test-support.ts';
import { BotMentioned } from './bot-mentioned.ts';
import { EmojiAdded, type EmojiCursor } from './emoji-added.ts';
import { MemberJoined } from './member-joined.ts';
import type { DiscordMessage } from './messages.ts';

const BOT = id(1);
const GUILD = id(2);
const CHANNEL = id(3);
const BOT_ROLE = id(4);
const ALICE = { id: id(10), username: 'alice', global_name: 'Alice' };
const ENABLED_AT = new Date('2026-12-15T10:00:00.000Z');

let messages: DiscordMessage[];
let guild: Record<string, unknown>;
/** A message posted `seconds` after the workflow was enabled (before it when negative). */
const post = (seconds: number, over: Partial<DiscordMessage> = {}): DiscordMessage => {
  const date = new Date(ENABLED_AT.getTime() + seconds * 1000);
  const message = {
    id: snowflakeAt(date),
    type: 0,
    content: 'hello',
    timestamp: date.toISOString(),
    author: ALICE,
    ...over,
  };
  messages.push(message);
  messages.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
  return message;
};
const check = (count: number, me = false, name = '✅') => ({
  reactions: [{ count, me, emoji: { id: null, name } }],
});

beforeEach(() => {
  messages = [];
  guild = { name: 'Team', system_channel_id: CHANNEL, system_channel_flags: 0 };
});

const fake = () =>
  fakeDiscord(({ url }) => {
    const path = url.pathname.replace('/api/v10', '');
    if (path === '/users/@me') return answer(200, { id: BOT });
    if (path === `/channels/${CHANNEL}`) return answer(200, { id: CHANNEL, guild_id: GUILD });
    if (path === `/guilds/${GUILD}`) return answer(200, guild);
    if (path === `/guilds/${GUILD}/roles`) {
      return answer(200, [{ id: GUILD }, { id: BOT_ROLE, tags: { bot_id: BOT } }]);
    }
    if (path === `/channels/${CHANNEL}/messages`) {
      const limit = Number(url.searchParams.get('limit'));
      const after = url.searchParams.get('after');
      const page = after
        ? messages.filter((m) => BigInt(m.id) > BigInt(after)).slice(0, limit)
        : messages.slice(-limit);
      return answer(200, page.toReversed());
    }
    return answer(404);
  });

const poller =
  (poll: PollFunction, params: Record<string, string>) =>
  (cursor: unknown = null, maxEvents = 50): Promise<PollResult> =>
    poll({
      triggerId: 't',
      userId: 'u',
      params,
      enabledAt: ENABLED_AT,
      cursor,
      accessToken: undefined,
      maxEvents,
    });
const keys = (result: PollResult) => result.events.map((e) => e.key);
const declared = (action: string) =>
  manifest.actions
    .find((a) => a.id === action)!
    .outputs.map((o) => o.key)
    .sort();

describe('discord.bot_mentioned', () => {
  const start = () => poller(new BotMentioned(fake().discord).poll, { channel: CHANNEL });

  test('fires on the bot and on its role, with the message without the mention', async () => {
    post(-5, { content: `<@${BOT}> too old` });
    post(1, { content: 'no mention' });
    post(2, { content: `<@${ALICE.id}> someone else` });
    const user = post(3, { content: `<@${BOT}> send the report` });
    const role = post(4, { content: `please <@&${BOT_ROLE}>` });
    const result = await start()();
    expect(keys(result)).toEqual([`message:${user.id}`, `message:${role.id}`]);
    expect(result.events[0]!.data).toMatchObject({ content: 'send the report', author: 'Alice' });
    expect(result.events[1]!.data.content).toBe('please');
    expect(Object.keys(result.events[0]!.data).sort()).toEqual(declared('discord.bot_mentioned'));
  });

  test('the bot mentioning itself starts nothing, and the next poll reads on', async () => {
    const poll = start();
    post(1, { content: `<@${BOT}>`, author: { id: BOT, username: 'AREA' } });
    const first = await poll();
    expect(first.events).toEqual([]);
    const next = post(2, { content: `<@!${BOT}> hi` });
    expect(keys(await poll(first.cursor))).toEqual([`message:${next.id}`]);
  });
});

describe('discord.emoji_added', () => {
  const start = (emoji = '✅') =>
    poller(new EmojiAdded(fake().discord).poll, { channel: CHANNEL, emoji });

  test('a message marked before the workflow was enabled never fires, a newer one does', async () => {
    const poll = start();
    const old = post(-20, check(1));
    const approvedLater = post(-10);
    const recent = post(1, check(2));
    const first = await poll();
    expect(keys(first)).toEqual([`emoji:✅:${recent.id}`]);
    expect(first.events[0]!.data).toMatchObject({ emoji: '✅', count: 2, messageId: recent.id });
    expect(Object.keys(first.events[0]!.data).sort()).toEqual(declared('discord.emoji_added'));

    Object.assign(approvedLater, check(1));
    Object.assign(old, check(5));
    const second = await poll(first.cursor);
    expect(keys(second)).toEqual([`emoji:✅:${approvedLater.id}`]);
    expect(keys(await poll(second.cursor))).toEqual([]);
  });

  test("the bot's own emoji does not count, an emoji on the bot's message does", async () => {
    post(1, check(1, true));
    const bots = post(2, { ...check(2, true), author: { id: BOT, username: 'AREA' } });
    post(3, check(1, false, '❌'));
    const result = await start()();
    expect(keys(result)).toEqual([`emoji:✅:${bots.id}`]);
    expect(result.events[0]!.data.count).toBe(1);
  });

  test.each([
    ['❤️', '❤'],
    ['❤', '❤️'],
    [':shipit:', 'shipit'],
    [`<:shipit:${id(50)}>`, 'shipit'],
    [`<a:shipit:${id(50)}>`, 'shipit'],
  ])('%s matches the reaction %s', async (typed, reacted) => {
    post(1, check(1, false, reacted));
    expect((await start(typed)()).events).toHaveLength(1);
  });

  test('a burst goes out in several polls, without loss or repeat', async () => {
    const poll = start();
    const all = [1, 2, 3].map((n) => post(n, check(1)));
    const first = await poll(null, 2);
    const second = await poll(first.cursor, 2);
    expect([...keys(first), ...keys(second)]).toEqual(all.map((m) => `emoji:✅:${m.id}`));
  });

  test('an old marked message coming back into the page after a deletion does not fire', async () => {
    const poll = start();
    post(-1000, check(1));
    for (let n = 0; n < 100; n++) post(-900 + n);
    const first = await poll();
    messages.pop();
    const second = await poll(first.cursor);
    expect(second.events).toEqual([]);
    expect((second.cursor as EmojiCursor).oldest).toBe((first.cursor as EmojiCursor).oldest);
  });

  test('an empty emoji fails without calling Discord', async () => {
    const { discord, calls } = fake();
    const poll = poller(new EmojiAdded(discord).poll, { channel: CHANNEL, emoji: ' ' });
    await expect(poll()).rejects.toMatchObject({ code: 'invalid_parameter' });
    expect(calls).toHaveLength(0);
  });
});

describe('discord.member_joined', () => {
  const start = () => poller(new MemberJoined(fake().discord).poll, { server: GUILD });

  test('fires for people who join, not for bots or ordinary messages', async () => {
    post(-5, { type: 7 });
    post(1);
    post(2, { type: 7, author: { id: id(11), username: 'helper', bot: true } });
    const joined = post(3, { type: 7 });
    const result = await start()();
    expect(result.events).toEqual([
      {
        key: `member:${joined.id}`,
        data: {
          member: 'Alice',
          memberId: ALICE.id,
          server: 'Team',
          joinedAt: joined.timestamp,
        },
      },
    ]);
    expect(Object.keys(result.events[0]!.data).sort()).toEqual(declared('discord.member_joined'));
  });

  test.each([
    { system_channel_id: null },
    { system_channel_flags: 1 },
    { system_channel_flags: 5 },
  ])('a server without welcome messages says so (%j)', async (settings) => {
    Object.assign(guild, settings);
    const err = await start()().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PollError);
    expect(err).toMatchObject({ code: 'welcome_messages_off' });
  });
});
