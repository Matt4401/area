import { describe, expect, test } from 'vitest';
import { answer } from '../test-support.ts';
import { GifSearch } from './klipy.ts';

const KEY = 'klipy-secret-key';
const gif = (name: string, format = 'gif') => ({
  media_formats: { [format]: { url: `https://static.klipy.com/${name}.gif` } },
});

const search = (respond: () => Response | Promise<Response>, key: string | undefined = KEY) => {
  const urls: URL[] = [];
  const gifs = new GifSearch(key, async (input) => {
    urls.push(new URL(String(input)));
    return respond();
  });
  return { gifs, urls };
};

describe('GifSearch', () => {
  test('searches workplace-safe GIFs, and the seed picks one of them', async () => {
    const { gifs, urls } = search(() => answer(200, { results: [gif('a'), gif('b', 'tinygif')] }));
    expect(await gifs.find('ship & party', 0)).toBe('https://static.klipy.com/a.gif');
    expect(await gifs.find('ship & party', 3)).toBe('https://static.klipy.com/b.gif');
    expect(urls[0]!.origin + urls[0]!.pathname).toBe('https://api.klipy.com/v2/search');
    expect(Object.fromEntries(urls[0]!.searchParams)).toMatchObject({
      key: KEY,
      q: 'ship & party',
      contentfilter: 'high',
    });
  });

  test('without a key it fails at once, without calling KLIPY', async () => {
    let called = false;
    const gifs = new GifSearch(undefined, async () => {
      called = true;
      return answer(200);
    });
    await expect(gifs.find('party', 0)).rejects.toMatchObject({
      code: 'gif_search_not_configured',
      retryable: false,
    });
    expect(called).toBe(false);
  });

  test.each([
    [() => answer(200, { results: [] }), 'gif_not_found', false],
    [() => answer(200, null), 'gif_not_found', false],
    [
      () => answer(200, { results: [{ media_formats: { gif: { url: 'http://x' } } }] }),
      'gif_not_found',
      false,
    ],
    [() => answer(401), 'gif_search_refused', false],
    [() => answer(429), 'gif_search_limited', true],
    [() => answer(503), 'gif_search_unavailable', true],
    [() => new Response('<html>'), 'gif_search_unavailable', true],
    [
      () => Promise.reject(new TypeError(`failed: https://api.klipy.com?key=${KEY}`)),
      'gif_search_unavailable',
      true,
    ],
  ])(
    'a failed search reports its code and never the key (%#)',
    async (respond, code, retryable) => {
      const err = (await search(respond)
        .gifs.find('party', 0)
        .catch((e: unknown) => e)) as Error;
      expect(err).toMatchObject({ code, retryable });
      expect(err.message).not.toContain(KEY);
    },
  );
});
