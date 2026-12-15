import { ReactionError } from '@area/connector-kit';
import { describe, expect, test, vi } from 'vitest';
import { GitHubApi, GitHubError } from './api.ts';

const answer = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  new Response(status === 204 || status === 304 ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
const api = (fetcher: typeof fetch) => new GitHubApi('https://api.github.com', fetcher, 1000);
const call = (fetcher: typeof fetch, token = 'ghu_secret') =>
  api(fetcher).request(token, 'GET', '/repos/a/b/issues');
const failureOf = async (promise: Promise<unknown>) => {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ReactionError);
  return err as ReactionError;
};

describe('GitHubApi', () => {
  test('sends the token, the version header and the query', async () => {
    const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(answer(200, [{ id: 1 }])));
    const res = await api(fetcher).request('ghu_x', 'GET', '/repos/a/b/issues', {
      query: { state: 'all', per_page: 100 },
      etag: '"abc"',
    });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(String(url)).toBe('https://api.github.com/repos/a/b/issues?state=all&per_page=100');
    expect(init?.headers).toMatchObject({
      authorization: 'Bearer ghu_x',
      'x-github-api-version': '2022-11-28',
      'if-none-match': '"abc"',
    });
    expect(res).toMatchObject({ status: 200, data: [{ id: 1 }], notModified: false });
  });

  test('a 304 is reported as not modified, not as an error', async () => {
    const res = await call(() => Promise.resolve(answer(304, null, { etag: '"abc"' })));
    expect(res).toMatchObject({ notModified: true, data: null, etag: '"abc"' });
  });

  test.each([500, 502, 503])('a %i is retryable', async (status) => {
    const err = await failureOf(call(() => Promise.resolve(answer(status))));
    expect(err).toMatchObject({ code: 'github_unavailable', retryable: true });
  });

  test('a 429, and a 403 with an exhausted limit, are rate_limited and retryable', async () => {
    const tooMany = await failureOf(call(() => Promise.resolve(answer(429))));
    const exhausted = await failureOf(
      call(() => Promise.resolve(answer(403, {}, { 'x-ratelimit-remaining': '0' }))),
    );
    const secondary = await failureOf(
      call(() => Promise.resolve(answer(403, {}, { 'retry-after': '30' }))),
    );
    for (const err of [tooMany, exhausted, secondary]) {
      expect(err).toMatchObject({ code: 'rate_limited', retryable: true });
    }
  });

  test('a rate limit says how long to wait, from Retry-After or from the reset time', async () => {
    const after = await failureOf(
      call(() => Promise.resolve(answer(429, {}, { 'retry-after': '30' }))),
    );
    expect(after).toBeInstanceOf(GitHubError);
    expect((after as GitHubError).retryAfterMs).toBe(30_000);
    const reset = String(Math.floor(Date.now() / 1000) + 120);
    const until = await failureOf(
      call(() =>
        Promise.resolve(
          answer(403, {}, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset }),
        ),
      ),
    );
    expect((until as GitHubError).retryAfterMs).toBeGreaterThan(100_000);
    expect((until as GitHubError).retryAfterMs).toBeLessThanOrEqual(120_000);
    const unsaid = await failureOf(call(() => Promise.resolve(answer(429))));
    expect((unsaid as GitHubError).retryAfterMs).toBe(60_000);
    const huge = await failureOf(
      call(() => Promise.resolve(answer(429, {}, { 'retry-after': '999999' }))),
    );
    expect((huge as GitHubError).retryAfterMs).toBe(3_600_000);
  });

  test('the status is kept, so a poll can report a rejected token', async () => {
    const err = await failureOf(call(() => Promise.resolve(answer(401))));
    expect((err as GitHubError).status).toBe(401);
  });

  test('a timeout and a network error are retryable', async () => {
    const reset = new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } });
    const timeout = Object.assign(new Error('aborted'), { name: 'TimeoutError' });
    for (const cause of [reset, timeout]) {
      const err = await failureOf(call(() => Promise.reject(cause)));
      expect(err).toMatchObject({ code: 'github_unavailable', retryable: true });
    }
  });

  test('a 401 means the token was revoked and is not retried', async () => {
    const err = await failureOf(call(() => Promise.resolve(answer(401))));
    expect(err).toMatchObject({ code: 'token_revoked', retryable: false });
  });

  test.each([403, 404, 422, 410])('a %i is permanent', async (status) => {
    const err = await failureOf(call(() => Promise.resolve(answer(status))));
    expect(err).toMatchObject({ code: 'github_rejected', retryable: false });
  });

  test('no error carries the token, an address or the response body', async () => {
    const leaky = () =>
      Promise.resolve(answer(422, { message: 'secret body for ghu_secret', url: 'https://x' }));
    const errors = [
      await failureOf(call(leaky)),
      await failureOf(call(() => Promise.reject(new Error('ghu_secret at api.github.com')))),
    ];
    for (const err of errors) expect(err.message).not.toMatch(/ghu_secret|secret body|github\.com/);
  });

  test('a path that leaves the API host never gets the token', async () => {
    const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(answer(200)));
    const err = await failureOf(api(fetcher).request('t', 'GET', '//evil.example/x'));
    expect(err.code).toBe('invalid_parameter');
    expect(fetcher).not.toHaveBeenCalled();
  });
});
