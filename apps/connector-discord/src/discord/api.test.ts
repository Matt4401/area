import { describe, expect, test } from 'vitest';
import { answer, BOT_TOKEN, fakeDiscord } from '../test-support.ts';
import { DiscordApi, DiscordError } from './api.ts';

const failureOf = async (response: Response | (() => never)) => {
  const { api } = fakeDiscord(() => (typeof response === 'function' ? response() : response));
  const err = await api.request('GET', '/users/@me').catch((e: unknown) => e);
  expect(err).toBeInstanceOf(DiscordError);
  return err as DiscordError;
};

describe('DiscordApi', () => {
  test('authenticates as the bot and keeps the API version in the path', async () => {
    const { api, calls } = fakeDiscord(() => answer(200, { id: '1' }));
    await api.request('POST', '/channels/123/messages', {
      body: { content: 'hi' },
      query: { a: 1 },
    });
    expect(calls[0]!.url.href).toBe('https://discord.test/api/v10/channels/123/messages?a=1');
    expect(calls[0]!.headers.authorization).toBe(`Bot ${BOT_TOKEN}`);
    expect(calls[0]!.headers['user-agent']).toMatch(/^DiscordBot \(/);
    expect(calls[0]!.body).toEqual({ content: 'hi' });
  });

  test('a 204 answers null', async () => {
    const { api } = fakeDiscord(() => answer(204));
    await expect(api.request('POST', '/x')).resolves.toBeNull();
  });

  test.each([
    [answer(500), 'discord_unavailable'],
    [answer(503), 'discord_unavailable'],
    [answer(429, { retry_after: 1.5, global: false }), 'rate_limited'],
  ])('a %#th transient answer is retryable', async (response, code) => {
    const err = await failureOf(response);
    expect(err).toMatchObject({ code, retryable: true });
  });

  test('a 429 carries the delay Discord asked for, from the body or the header', async () => {
    expect((await failureOf(answer(429, { retry_after: 1.5 }))).retryAfterMs).toBe(1500);
    expect((await failureOf(answer(429, {}, { 'retry-after': '3' }))).retryAfterMs).toBe(3000);
    expect((await failureOf(answer(429, { retry_after: 2 }))).message).toContain('2000 ms');
  });

  test('a timeout or a network error is retryable', async () => {
    const err = await failureOf(() => {
      throw new TypeError(`fetch failed for https://discord.test?token=${BOT_TOKEN}`);
    });
    expect(err).toMatchObject({ code: 'discord_unavailable', retryable: true });
    expect(err.message).not.toContain(BOT_TOKEN);
  });

  test.each([
    [401, {}, 'bot_token_invalid'],
    [403, { code: 50001 }, 'missing_permission'],
    [403, { code: 50007 }, 'dm_closed'],
    [404, { code: 10003 }, 'unknown_target'],
    [400, { code: 50035 }, 'discord_rejected'],
  ])('a %i answer is not retryable', async (status, body, code) => {
    const err = await failureOf(answer(status, { ...body, message: `bad ${BOT_TOKEN}` }));
    expect(err).toMatchObject({ code, retryable: false });
    expect(err.message).not.toContain(BOT_TOKEN);
    expect(err.message).not.toContain('bad');
  });

  test('an unreadable body is retryable', async () => {
    const { api } = fakeDiscord(() => new Response('<html>', { status: 200 }));
    await expect(api.request('GET', '/x')).rejects.toMatchObject({
      code: 'discord_unavailable',
      retryable: true,
    });
  });

  test.each(['channels/1', '/../x', '/channels/1?x=1', '/channels/a.b', '//evil.test/x'])(
    'refuses the path %s without calling Discord',
    async (path) => {
      const { api, calls } = fakeDiscord(() => answer(200));
      await expect(api.request('GET', path)).rejects.toMatchObject({ code: 'invalid_parameter' });
      expect(calls).toHaveLength(0);
    },
  );

  test('a trailing slash on the base URL is ignored', async () => {
    const urls: string[] = [];
    const api = new DiscordApi('t', 'https://discord.test/api/v10/', (input) => {
      urls.push(String(input));
      return Promise.resolve(answer(200, {}));
    });
    await api.request('GET', '/users/@me');
    expect(urls).toEqual(['https://discord.test/api/v10/users/@me']);
  });
});
