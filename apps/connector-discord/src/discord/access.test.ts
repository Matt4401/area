// One bot serves every user, so these tests hold the line between users: Alice manages her server,
// Bob manages his, the bot is in both.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { type GuardedNode, PollError, type TokenClient } from '@area/connector-kit';
import { MessageFailure } from '@area/messaging';
import { manifest } from '../manifest.ts';
import { ChannelOptions } from '../options.ts';
import { answer, BOT_TOKEN, fakeDiscord, id } from '../test-support.ts';
import { DiscordAccess, TARGET_PARAMS } from './access.ts';

const ALICE_SERVER = id(1);
const BOB_SERVER = id(2);
const ALICE_CHANNEL = id(11);
const BOB_CHANNEL = id(12);
const DM_CHANNEL = id(13);
const ALICE_MEMBER = id(21);
const BOB_MEMBER = id(22);

const MANAGE_SERVER = '32';
const ADMINISTRATOR = '8';
/** View Channels and Send Messages: an ordinary member. */
const MEMBER = '3072';

/** What each user token lists as its servers. */
let serversOf: Record<string, { id: string; owner?: boolean; permissions?: string }[]>;
let memberStatus: number;

beforeEach(() => {
  memberStatus = 200;
  serversOf = {
    alice: [
      { id: ALICE_SERVER, permissions: MANAGE_SERVER },
      // Alice is a plain member of Bob's server.
      { id: BOB_SERVER, permissions: MEMBER },
    ],
    bob: [{ id: BOB_SERVER, owner: true, permissions: MEMBER }],
  };
});

function setup() {
  const fake = fakeDiscord(({ url, headers }) => {
    const path = url.pathname.replace('/api/v10', '');
    if (path === '/users/@me/guilds') {
      if (headers.authorization === `Bot ${BOT_TOKEN}`) {
        return answer(200, [
          { id: ALICE_SERVER, name: 'Alice' },
          { id: BOB_SERVER, name: 'Bob' },
        ]);
      }
      const servers = serversOf[headers.authorization!.replace('Bearer ', '')];
      return servers ? answer(200, servers) : answer(401);
    }
    if (path === `/channels/${ALICE_CHANNEL}`) return answer(200, { guild_id: ALICE_SERVER });
    if (path === `/channels/${BOB_CHANNEL}`) return answer(200, { guild_id: BOB_SERVER });
    if (path === `/channels/${DM_CHANNEL}`) return answer(200, {});
    if (path === `/guilds/${ALICE_SERVER}/channels`) {
      return answer(200, [{ id: ALICE_CHANNEL, name: 'general', type: 0, position: 0 }]);
    }
    if (path === `/guilds/${BOB_SERVER}/channels`) {
      return answer(200, [{ id: BOB_CHANNEL, name: 'private', type: 0, position: 0 }]);
    }
    const member = { [ALICE_SERVER]: ALICE_MEMBER, [BOB_SERVER]: BOB_MEMBER };
    const [, , server, , user] = path.split('/');
    if (path.includes('/members/') && member[server!] === user) return answer(memberStatus);
    return answer(404);
  });
  const tokens = {
    forUser: vi.fn((userId: string) => Promise.resolve(userId)),
    reportRejected: vi.fn(() => Promise.resolve()),
  };
  const access = new DiscordAccess(fake.discord, tokens as unknown as TokenClient);
  return { ...fake, tokens, access };
}
const DENIED = { code: 'server_not_allowed', retryable: false };

describe('check', () => {
  test.each([
    ['channel', ALICE_CHANNEL, BOB_CHANNEL],
    ['server', ALICE_SERVER, BOB_SERVER],
    ['user', ALICE_MEMBER, BOB_MEMBER],
  ])('%s: only in the servers the user manages', async (key, own, other) => {
    const { access } = setup();
    await expect(access.check('alice', { [key]: own })).resolves.toBeUndefined();
    await expect(access.check('alice', { [key]: other })).rejects.toMatchObject(DENIED);
    await expect(access.check('bob', { [key]: other })).resolves.toBeUndefined();
    await expect(access.check('bob', { [key]: own })).rejects.toMatchObject(DENIED);
  });

  test('owner, Administrator and Manage Server can, an ordinary member cannot', async () => {
    const allowed = async (server: object) => {
      serversOf.alice = [{ id: ALICE_SERVER, ...server }];
      return setup()
        .access.check('alice', { server: ALICE_SERVER })
        .then(
          () => true,
          () => false,
        );
    };
    expect(await allowed({ owner: true, permissions: '0' })).toBe(true);
    expect(await allowed({ permissions: ADMINISTRATOR })).toBe(true);
    expect(await allowed({ permissions: MANAGE_SERVER })).toBe(true);
    expect(await allowed({ permissions: MEMBER })).toBe(false);
    expect(await allowed({})).toBe(false);
  });

  test('a direct message channel of the bot is refused', async () => {
    const { access } = setup();
    await expect(access.check('alice', { channel: DM_CHANNEL })).rejects.toMatchObject(DENIED);
  });

  test('every target is checked, and a node without any is refused', async () => {
    const { access } = setup();
    await expect(
      access.check('alice', { channel: ALICE_CHANNEL, user: BOB_MEMBER }),
    ).rejects.toMatchObject(DENIED);
    await expect(access.check('alice', { content: 'hi' })).rejects.toMatchObject({
      code: 'invalid_parameter',
    });
  });

  test('a Discord failure while looking for a member is not a refusal', async () => {
    memberStatus = 503;
    await expect(setup().access.check('alice', { user: ALICE_MEMBER })).rejects.toMatchObject({
      code: 'discord_unavailable',
      retryable: true,
    });
  });

  test("a user's servers are asked once a minute, and a failed ask is not kept", async () => {
    vi.useFakeTimers();
    try {
      const { access, calls } = setup();
      await access.check('alice', { server: ALICE_SERVER });
      await access.check('alice', { server: ALICE_SERVER });
      expect(calls).toHaveLength(1);
      // Alice loses Manage Server.
      serversOf.alice = [{ id: ALICE_SERVER, permissions: MEMBER }];
      vi.advanceTimersByTime(60_000);
      await expect(access.check('alice', { server: ALICE_SERVER })).rejects.toMatchObject(DENIED);

      await expect(access.check('carol', { server: ALICE_SERVER })).rejects.toThrow();
      serversOf.carol = [{ id: ALICE_SERVER, owner: true }];
      await expect(access.check('carol', { server: ALICE_SERVER })).resolves.toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});

test('every node of the manifest names a required target the check knows', () => {
  for (const node of [...manifest.actions, ...manifest.reactions]) {
    const targets = node.params.filter((p) => (TARGET_PARAMS as readonly string[]).includes(p.key));
    expect(targets, node.id).toHaveLength(1);
  }
});

test('the pickers list only the servers the user manages', async () => {
  const { access, discord } = setup();
  const options = new ChannelOptions(discord, access);
  const context = (token: string) => ({ userId: 'u', token, values: {} });
  expect(await options.sendMessage(context('alice'))).toEqual([
    { value: ALICE_CHANNEL, label: '#general (Alice)' },
  ]);
  expect(await options.memberJoined(context('bob'))).toEqual([{ value: BOB_SERVER, label: 'Bob' }]);
});

describe('checkJob', () => {
  test("uses the token of the workflow's owner", async () => {
    const { access, tokens } = setup();
    await access.checkJob('alice', { channel: ALICE_CHANNEL });
    expect(tokens.forUser).toHaveBeenCalledWith('alice');
    await expect(access.checkJob('alice', { channel: BOB_CHANNEL })).rejects.toMatchObject(DENIED);
  });

  test('without a connection it fails before any call to Discord', async () => {
    const { access, tokens, calls } = setup();
    tokens.forUser.mockRejectedValue(
      new MessageFailure('token_not_connected', 'no token', { retryable: false }),
    );
    await expect(access.checkJob('alice', { channel: ALICE_CHANNEL })).rejects.toMatchObject({
      code: 'token_not_connected',
      retryable: false,
    });
    expect(calls).toHaveLength(0);
  });

  test('a token Discord refuses is reported, so the connection shows as revoked', async () => {
    const { access, tokens } = setup();
    await expect(access.checkJob('mallory', { channel: ALICE_CHANNEL })).rejects.toMatchObject({
      code: 'token_revoked',
      retryable: false,
    });
    expect(tokens.reportRejected).toHaveBeenCalledWith('mallory');
  });
});

describe('guard', () => {
  const action = (accessToken: string | undefined, channel: string): GuardedNode => ({
    kind: 'action',
    node: 'discord.message_posted',
    userId: 'u',
    params: { channel },
    accessToken,
  });

  test('a poll is refused with a poll error the kit understands', async () => {
    const { access } = setup();
    await expect(access.guard(action('alice', ALICE_CHANNEL))).resolves.toBeUndefined();
    const refused = (token: string | undefined, channel: string) =>
      access.guard(action(token, channel)).catch((err: unknown) => err);
    expect(await refused('alice', BOB_CHANNEL)).toMatchObject({ code: 'server_not_allowed' });
    expect(await refused('alice', BOB_CHANNEL)).toBeInstanceOf(PollError);
    expect(await refused(undefined, ALICE_CHANNEL)).toMatchObject({ code: 'token_not_connected' });
    // A 401 on the user's token makes the kit report the connection.
    expect(await refused('mallory', ALICE_CHANNEL)).toMatchObject({ status: 401 });
  });

  test("a REAction is checked with its owner's token", async () => {
    const { access, tokens } = setup();
    const reaction = (channel: string): GuardedNode => ({
      kind: 'reaction',
      node: 'discord.send_message',
      userId: 'alice',
      params: { channel },
      accessToken: undefined,
    });
    await access.guard(reaction(ALICE_CHANNEL));
    expect(tokens.forUser).toHaveBeenCalledWith('alice');
    await expect(access.guard(reaction(BOB_CHANNEL))).rejects.toMatchObject(DENIED);
  });
});
