import { describe, expect, test } from 'vitest';
import { answer, BOT_TOKEN, type Call, fakeDiscord, id } from '../test-support.ts';
import { GifSearch } from '../gifs/klipy.ts';
import { DiscordReactions, nonceOf } from './reactions.ts';

const job = (reaction: string, params: Record<string, unknown>, over = {}) => ({
  runId: '0b9a4d1e-6c55-4a40-9a5e-3e9f2b2f4c11',
  attempt: 1,
  try: 1,
  nodeId: 'node_3',
  userId: '5d0f2c1a-0a8e-4bb0-8c43-7b3f1f8a9e21',
  reaction,
  params: params as never,
  ...over,
});

const CHANNEL = id(1);
const GUILD = id(2);
const MEMBER = id(3);
const DM = id(4);
const GIF = 'https://static.klipy.com/party.gif';
const MESSAGE = id(5);

/** A GIF search that always finds the same one. */
const gifs = new GifSearch('klipy-key', () =>
  Promise.resolve(answer(200, { results: [{ media_formats: { gif: { url: GIF } } }] })),
);

/** Discord as the REActions need it: a channel in a server, a DM channel, message creation. */
function discordAnswering(onSend?: (call: Call) => Response | undefined) {
  return fakeDiscord((call) => {
    const path = call.url.pathname.replace('/api/v10', '');
    if (call.method === 'GET' && path === `/channels/${CHANNEL}`) {
      return answer(200, { id: CHANNEL, guild_id: GUILD, type: 0 });
    }
    if (call.method === 'POST' && path === '/users/@me/channels') return answer(200, { id: DM });
    if (call.method === 'POST' && path.endsWith('/messages')) {
      const channel = path.split('/')[2];
      return onSend?.(call) ?? answer(200, { id: MESSAGE, channel_id: channel });
    }
    if (call.method === 'PUT' && path.includes('/messages/pins/')) return answer(204);
    return answer(404, { code: 10003 });
  });
}

describe('discord.send_message', () => {
  test('posts in the channel and publishes the message id, channel and link', async () => {
    const { discord, calls } = discordAnswering();
    const out = await new DiscordReactions(discord, gifs).sendMessage(
      job('discord.send_message', { channel: CHANNEL, content: 'New bug: crash' }),
    );
    expect(out).toEqual({
      messageId: MESSAGE,
      channelId: CHANNEL,
      url: `https://discord.com/channels/${GUILD}/${CHANNEL}/${MESSAGE}`,
    });
    const send = calls.at(-1)!;
    expect(send.url.pathname).toBe(`/api/v10/channels/${CHANNEL}/messages`);
    expect(send.body).toMatchObject({ content: 'New bug: crash', enforce_nonce: true });
  });

  test('@everyone and role mentions in the content ping nobody', async () => {
    const { discord, calls } = discordAnswering();
    await new DiscordReactions(discord, gifs).sendMessage(
      job('discord.send_message', { channel: CHANNEL, content: '@everyone <@&1> look' }),
    );
    expect(calls.at(-1)!.body!.allowed_mentions).toEqual({ parse: [] });
  });

  test('every try of a node sends the same nonce; another attempt or node does not', async () => {
    const { discord, calls } = discordAnswering();
    const reactions = new DiscordReactions(discord, gifs);
    const params = { channel: CHANNEL, content: 'hi' };
    await reactions.sendMessage(job('discord.send_message', params, { try: 1 }));
    await reactions.sendMessage(job('discord.send_message', params, { try: 2 }));
    await reactions.sendMessage(job('discord.send_message', params, { attempt: 2 }));
    const nonces = calls.filter((c) => c.method === 'POST').map((c) => c.body!.nonce);
    expect(nonces[0]).toBe(nonces[1]);
    expect(nonces[2]).not.toBe(nonces[0]);
    expect(String(nonces[0]).length).toBeLessThanOrEqual(25);
    expect(nonceOf({ runId: 'r', attempt: 1, nodeId: 'node_1' })).not.toBe(
      nonceOf({ runId: 'r', attempt: 1, nodeId: 'node_2' }),
    );
  });

  test('content over 2000 characters fails at once, before any call', async () => {
    const { discord, calls } = discordAnswering();
    await expect(
      new DiscordReactions(discord, gifs).sendMessage(
        job('discord.send_message', { channel: CHANNEL, content: 'x'.repeat(2001) }),
      ),
    ).rejects.toMatchObject({ code: 'content_too_long', retryable: false });
    expect(calls).toHaveLength(0);
  });

  test('a channel that is not a Discord id fails at once, before any call', async () => {
    const { discord, calls } = discordAnswering();
    await expect(
      new DiscordReactions(discord, gifs).sendMessage(
        job('discord.send_message', { channel: '#general', content: 'hi' }),
      ),
    ).rejects.toMatchObject({ code: 'invalid_parameter', retryable: false });
    expect(calls).toHaveLength(0);
  });

  test.each([
    [answer(503), 'discord_unavailable', true],
    [answer(429, { retry_after: 1 }), 'rate_limited', true],
    [answer(403, { code: 50013 }), 'missing_permission', false],
    [answer(404, { code: 10003 }), 'unknown_target', false],
  ])('a failed send reports its code (%#)', async (response, code, retryable) => {
    const { discord } = discordAnswering(() => response);
    const err = await new DiscordReactions(discord, gifs)
      .sendMessage(job('discord.send_message', { channel: CHANNEL, content: 'hi' }))
      .catch((e: unknown) => e);
    expect(err).toMatchObject({ code, retryable });
    expect(JSON.stringify(err)).not.toContain(BOT_TOKEN);
  });
});

describe('discord.send_dm', () => {
  test('opens the DM channel, then sends in it', async () => {
    const { discord, calls } = discordAnswering();
    const out = await new DiscordReactions(discord, gifs).sendDm(
      job('discord.send_dm', { user: MEMBER, content: 'You have a new bug' }),
    );
    expect(out).toEqual({ messageId: MESSAGE, channelId: DM });
    expect(calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual([
      'POST /api/v10/users/@me/channels',
      `POST /api/v10/channels/${DM}/messages`,
    ]);
    expect(calls[0]!.body).toEqual({ recipient_id: MEMBER });
    expect(calls[1]!.body).toMatchObject({ allowed_mentions: { parse: [] }, enforce_nonce: true });
  });

  test('a member who closed their DMs gives a non-retryable dm_closed', async () => {
    const { discord } = discordAnswering(() => answer(403, { code: 50007 }));
    await expect(
      new DiscordReactions(discord, gifs).sendDm(
        job('discord.send_dm', { user: MEMBER, content: 'hi' }),
      ),
    ).rejects.toMatchObject({ code: 'dm_closed', retryable: false });
  });

  test('a user that is not a Discord id fails at once', async () => {
    const { discord, calls } = discordAnswering();
    await expect(
      new DiscordReactions(discord, gifs).sendDm(
        job('discord.send_dm', { user: 'lead', content: 'hi' }),
      ),
    ).rejects.toMatchObject({ code: 'invalid_parameter' });
    expect(calls).toHaveLength(0);
  });
});

describe('discord.reply_to_message', () => {
  const original = id(6);

  test('answers the message, pings nobody, and publishes the id of the reply', async () => {
    const { discord, calls } = discordAnswering();
    const out = await new DiscordReactions(discord, gifs).replyToMessage(
      job('discord.reply_to_message', {
        channel: CHANNEL,
        messageId: original,
        content: 'On it @everyone',
      }),
    );
    expect(out).toMatchObject({ messageId: MESSAGE, channelId: CHANNEL });
    expect(calls.at(-1)!.body).toMatchObject({
      content: 'On it @everyone',
      message_reference: { message_id: original },
      allowed_mentions: { parse: [] },
      enforce_nonce: true,
    });
  });

  test.each([
    { messageId: 'nope', content: 'hi' },
    { messageId: original, content: '' },
  ])('refuses %j before any call', async (params) => {
    const { discord, calls } = discordAnswering();
    await expect(
      new DiscordReactions(discord, gifs).replyToMessage(
        job('discord.reply_to_message', { channel: CHANNEL, ...params }),
      ),
    ).rejects.toMatchObject({ code: 'invalid_parameter', retryable: false });
    expect(calls).toHaveLength(0);
  });
});

describe('discord.send_gif', () => {
  const send = async (params: Record<string, unknown>) => {
    const { discord, calls } = discordAnswering();
    const out = await new DiscordReactions(discord, gifs).sendGif(
      job('discord.send_gif', { channel: CHANNEL, ...params }),
    );
    return { out, body: calls.at(-1)!.body! };
  };

  test('a keyword posts the GIF found, credited to KLIPY', async () => {
    const { out, body } = await send({ gif: 'party', content: 'Released!' });
    expect(out).toMatchObject({ messageId: MESSAGE, gifUrl: GIF });
    expect(body).toMatchObject({
      content: 'Released!',
      embeds: [{ image: { url: GIF }, footer: { text: 'Powered by KLIPY' } }],
      allowed_mentions: { parse: [] },
      enforce_nonce: true,
    });
  });

  test('a link is posted as text, for Discord to preview, without searching', async () => {
    const link = 'https://klipy.com/gifs/party';
    const { out, body } = await send({ gif: link, content: 'Released!' });
    expect(out.gifUrl).toBe(link);
    expect(body.content).toBe(`Released!\n${link}`);
    expect(body.embeds).toBeUndefined();
    expect((await send({ gif: link, content: null })).body.content).toBe(link);
  });

  test.each(['', '  ', null, 'http://plain.test/a.gif', 'https://a.test/x y.gif'])(
    'refuses %j before any call',
    async (gif) => {
      const { discord, calls } = discordAnswering();
      await expect(
        new DiscordReactions(discord, gifs).sendGif(
          job('discord.send_gif', { channel: CHANNEL, gif }),
        ),
      ).rejects.toMatchObject({ code: 'invalid_parameter', retryable: false });
      expect(calls).toHaveLength(0);
    },
  );
});

describe('discord.send_rich_message', () => {
  const send = async (params: Record<string, unknown>) => {
    const { discord, calls } = discordAnswering();
    await new DiscordReactions(discord, gifs).sendRichMessage(
      job('discord.send_rich_message', { channel: CHANNEL, ...params }),
    );
    return calls.at(-1)!.body!;
  };

  test('posts a card with every field', async () => {
    const body = await send({
      title: 'New bug',
      content: 'The login page crashes',
      color: 'red',
      link: 'https://example.com/issues/1',
      image: 'https://example.com/shot.png',
    });
    expect(body).toMatchObject({
      embeds: [
        {
          title: 'New bug',
          description: 'The login page crashes',
          color: 0xed4245,
          url: 'https://example.com/issues/1',
          image: { url: 'https://example.com/shot.png' },
        },
      ],
      allowed_mentions: { parse: [] },
      enforce_nonce: true,
    });
  });

  test('optional fields left empty are not sent', async () => {
    const body = await send({ title: 'Hi', content: '', color: null, link: ' ' });
    expect(body.embeds).toEqual([{ title: 'Hi' }]);
  });

  test.each([
    [{ title: '' }, 'invalid_parameter'],
    [{ title: 'x'.repeat(257) }, 'content_too_long'],
    [{ title: 'Hi', content: 'x'.repeat(4097) }, 'content_too_long'],
    [{ title: 'Hi', color: 'constructor' }, 'invalid_parameter'],
    [{ title: 'Hi', link: 'javascript:alert(1)' }, 'invalid_parameter'],
  ])('refuses bad fields (%#)', async (params, code) => {
    await expect(send(params)).rejects.toMatchObject({ code, retryable: false });
  });

  test('every color of the manifest is known', async () => {
    const { manifest } = await import('../manifest.ts');
    const node = manifest.reactions.find((r) => r.id === 'discord.send_rich_message')!;
    const color = node.params.find((p) => p.key === 'color') as { options: { value: string }[] };
    for (const { value } of color.options) {
      const body = await send({ title: 'Hi', color: value });
      expect((body.embeds as { color: unknown }[])[0]!.color).toEqual(expect.any(Number));
    }
  });
});

describe('discord.pin_message', () => {
  test('pins the message', async () => {
    const { discord, calls } = discordAnswering();
    const out = await new DiscordReactions(discord, gifs).pinMessage(
      job('discord.pin_message', { channel: CHANNEL, messageId: MESSAGE }),
    );
    expect(out).toEqual({ messageId: MESSAGE, channelId: CHANNEL });
    expect(calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual([
      `PUT /api/v10/channels/${CHANNEL}/messages/pins/${MESSAGE}`,
    ]);
  });

  test('a full channel gives pins_full', async () => {
    const { discord } = fakeDiscord(() => answer(400, { code: 30003 }));
    await expect(
      new DiscordReactions(discord, gifs).pinMessage(
        job('discord.pin_message', { channel: CHANNEL, messageId: MESSAGE }),
      ),
    ).rejects.toMatchObject({ code: 'pins_full', retryable: false });
  });
});

test('handlers name every REAction of the manifest', async () => {
  const { manifest } = await import('../manifest.ts');
  const { discord } = discordAnswering();
  expect(Object.keys(new DiscordReactions(discord, gifs).handlers).sort()).toEqual(
    manifest.reactions.map((r) => r.id).sort(),
  );
});
