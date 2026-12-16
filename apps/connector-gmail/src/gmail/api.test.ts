import { ReactionError } from '@area/connector-kit';
import { describe, expect, test, vi } from 'vitest';
import { answer, googleError } from '../test-support.ts';
import { GmailApi, GmailError, reasonsOf } from './api.ts';

const SECRET = 'ya29.secret-token';
const api = (fetcher: typeof fetch) => new GmailApi('https://gmail.googleapis.com', fetcher, 1000);
const call = (fetcher: typeof fetch) => api(fetcher).request(SECRET, 'GET', '/profile');
const failureOf = async (promise: Promise<unknown>) => {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(GmailError);
  return err as GmailError;
};
const once = (response: Response) => () => Promise.resolve(response);

describe('GmailApi', () => {
  test('calls the mailbox of the signed-in user with the token and the query', async () => {
    const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(answer(200, { historyId: '7' })));
    const res = await api(fetcher).request('ya29.x', 'GET', '/messages/m1', {
      query: { format: 'metadata', metadataHeaders: ['From', 'To'], labelId: undefined },
    });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(String(url)).toBe(
      'https://gmail.googleapis.com/gmail/v1/users/me/messages/m1?format=metadata&metadataHeaders=From&metadataHeaders=To',
    );
    expect(init?.headers).toMatchObject({ authorization: 'Bearer ya29.x' });
    expect(init?.redirect).toBe('error');
    expect(res).toEqual({ historyId: '7' });
  });

  test('sends a JSON body on POST', async () => {
    const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(answer(200, { id: 'm2' })));
    await api(fetcher).request('ya29.x', 'POST', '/messages/send', { body: { raw: 'abc' } });
    const [, init] = fetcher.mock.calls[0]!;
    expect(init?.body).toBe('{"raw":"abc"}');
    expect(init?.headers).toMatchObject({ 'content-type': 'application/json' });
  });

  test.each(['/../../oauth2/v1/x', 'messages', '/%2e%2e/%2e%2e/%2e%2e/x'])(
    'refuses the path %s without calling Google',
    async (path) => {
      const fetcher = vi.fn<typeof fetch>();
      await expect(api(fetcher).request('ya29.x', 'GET', path)).rejects.toMatchObject({
        code: 'invalid_parameter',
        retryable: false,
      });
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

  test.each([500, 502, 503])('a %i is gmail_unavailable and retryable', async (status) => {
    const err = await failureOf(call(once(answer(status))));
    expect(err).toMatchObject({ code: 'gmail_unavailable', retryable: true, status });
  });

  test('a network error and a timeout are gmail_unavailable and retryable', async () => {
    const reset = await failureOf(call(() => Promise.reject(new TypeError('fetch failed'))));
    const slow = new GmailApi(
      'https://gmail.googleapis.com',
      (_url, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error)),
        ),
      10,
    );
    const timeout = await failureOf(slow.request(SECRET, 'GET', '/profile'));
    for (const err of [reset, timeout]) {
      expect(err).toMatchObject({ code: 'gmail_unavailable', retryable: true });
    }
  });

  test('an unreadable success is gmail_unavailable and retryable', async () => {
    const err = await failureOf(call(once(new Response('<html>', { status: 200 }))));
    expect(err).toMatchObject({ code: 'gmail_unavailable', retryable: true });
  });

  test.each([
    ['a 429', answer(429)],
    ['a 403 rateLimitExceeded', googleError(403, 'rateLimitExceeded')],
    ['a 403 userRateLimitExceeded', googleError(403, 'userRateLimitExceeded')],
    [
      'a 403 RATE_LIMIT_EXCEEDED ErrorInfo',
      answer(403, { error: { details: [{ reason: 'RATE_LIMIT_EXCEEDED' }] } }),
    ],
  ])('%s is rate_limited and retryable', async (_name, response) => {
    const err = await failureOf(call(once(response)));
    expect(err).toMatchObject({ code: 'rate_limited', retryable: true });
  });

  test('a rate limit says how long to wait: Retry-After, else a minute, at most an hour', async () => {
    const said = await failureOf(call(once(answer(429, {}, { 'retry-after': '30' }))));
    expect(said.retryAfterMs).toBe(30_000);
    const unsaid = await failureOf(call(once(answer(429))));
    expect(unsaid.retryAfterMs).toBe(60_000);
    const huge = await failureOf(call(once(answer(429, {}, { 'retry-after': '999999' }))));
    expect(huge.retryAfterMs).toBe(3_600_000);
  });

  test('a 401 is token_revoked, with its status for the poll handler', async () => {
    const err = await failureOf(call(once(answer(401))));
    expect(err).toMatchObject({ code: 'token_revoked', retryable: false, status: 401 });
  });

  test.each(['insufficientPermissions', 'accessNotConfigured'])(
    'a 403 %s is gmail_forbidden and not retryable',
    async (reason) => {
      const err = await failureOf(call(once(googleError(403, reason))));
      expect(err).toMatchObject({ code: 'gmail_forbidden', retryable: false });
    },
  );

  test('a 404 is not_found and not retryable', async () => {
    const err = await failureOf(call(once(googleError(404, 'notFound'))));
    expect(err).toMatchObject({ code: 'not_found', retryable: false });
  });

  test.each([400, 403, 409, 413])('any other %i is gmail_rejected and not retryable', async (s) => {
    const err = await failureOf(call(once(googleError(s, 'something'))));
    expect(err).toMatchObject({ code: 'gmail_rejected', retryable: false });
  });

  test('no error carries the token, an address or the response body', async () => {
    const leaky = answer(400, {
      error: { message: `bad recipient someone@example.com with ${SECRET}`, errors: [] },
    });
    const errors = [
      await failureOf(call(once(leaky))),
      await failureOf(call(once(answer(401, { error: { message: SECRET } })))),
      await failureOf(call(() => Promise.reject(new Error(`ECONNRESET ${SECRET}`)))),
    ];
    for (const err of errors) {
      expect(err).toBeInstanceOf(ReactionError);
      expect(`${err.message} ${err.code} ${String(err.stack)}`).not.toMatch(
        /ya29|@example\.com|bad recipient/,
      );
    }
  });
});

describe('reasonsOf', () => {
  test('reads both error shapes and ignores anything else', () => {
    expect(
      reasonsOf({ error: { errors: [{ reason: 'a' }], details: [{ reason: 'b' }, 'x'] } }),
    ).toEqual(new Set(['a', 'b']));
    expect(reasonsOf(null)).toEqual(new Set());
    expect(reasonsOf('<html>')).toEqual(new Set());
  });
});
