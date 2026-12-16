import { MAX_PARAM_OPTIONS } from '@area/contracts';
import { expect, test } from 'vitest';
import { botServers, listChannels, serverOptions } from './channels.ts';
import { answer, fakeDiscord, id } from '../test-support.ts';

const channel = (n: number, name: string, type: number, position = n) => ({
  id: id(n),
  name,
  type,
  position,
});

test('lists the text and announcement channels of every server, as #channel (server)', async () => {
  const { api } = fakeDiscord(({ url }) => {
    if (url.pathname.endsWith('/users/@me/guilds')) {
      return answer(200, [
        { id: id(900), name: 'Team' },
        { id: id(901), name: 'Alpha' },
      ]);
    }
    if (url.pathname.endsWith(`/guilds/${id(900)}/channels`)) {
      return answer(200, [
        channel(3, 'bugs', 0, 2),
        channel(4, 'Voice', 2),
        channel(5, 'Text channels', 4),
        channel(6, 'general', 0, 1),
        channel(7, 'news', 5, 3),
        channel(8, 'forum', 15),
      ]);
    }
    return answer(200, [channel(10, 'lobby', 0)]);
  });
  expect(await listChannels(api, await botServers(api))).toEqual([
    { value: id(10), label: '#lobby (Alpha)' },
    { value: id(6), label: '#general (Team)' },
    { value: id(3), label: '#bugs (Team)' },
    { value: id(7), label: '#news (Team)' },
  ]);
});

test('stops at MAX_PARAM_OPTIONS', async () => {
  let guilds = 0;
  const { api, calls } = fakeDiscord(({ url }) => {
    if (url.pathname.endsWith('/users/@me/guilds')) {
      return answer(
        200,
        [1, 2, 3].map((n) => ({ id: id(n), name: `g${n}` })),
      );
    }
    guilds++;
    return answer(
      200,
      Array.from({ length: 600 }, (_, i) => channel(i, `c${i}`, 0)),
    );
  });
  expect(await listChannels(api, await botServers(api))).toHaveLength(MAX_PARAM_OPTIONS);
  expect(guilds).toBe(2);
  expect(calls).toHaveLength(3);
});

test('lists the servers by name', async () => {
  const { api } = fakeDiscord(() =>
    answer(200, [
      { id: id(900), name: 'Team' },
      { id: id(901), name: 'Alpha' },
    ]),
  );
  expect(serverOptions(await botServers(api))).toEqual([
    { value: id(901), label: 'Alpha' },
    { value: id(900), label: 'Team' },
  ]);
});

test('reads every page of the servers the bot is in', async () => {
  const all = Array.from({ length: 250 }, (_, n) => ({ id: id(n), name: `g${n}` }));
  const { api, calls } = fakeDiscord(({ url }) => {
    const after = BigInt(url.searchParams.get('after')!);
    return answer(200, all.filter((g) => BigInt(g.id) > after).slice(0, 200));
  });
  expect(await botServers(api)).toHaveLength(250);
  expect(calls).toHaveLength(2);
});
