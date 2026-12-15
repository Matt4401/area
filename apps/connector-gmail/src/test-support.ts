import { GmailApi } from './gmail/api.ts';
import type { GmailService } from './gmail/gmail.service.ts';

/** A JSON answer as Gmail would send it. */
export const answer = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

/** A Google error body carrying `reason`, in the legacy shape. */
export const googleError = (status: number, reason: string) =>
  answer(status, { error: { code: status, message: 'nope', errors: [{ reason }] } });

export interface Call {
  method: string;
  url: URL;
  /** Path under `/gmail/v1/users/me`, e.g. `/messages/abc`. */
  path: string;
  body: unknown;
  headers: Record<string, string>;
}

/** The fixed fake token: `credentials` is not involved. */
export const TEST_TOKEN = 'ya29.test-token';

/** A Gmail service whose API answers from `respond`, recording every call. */
export function fakeGmail(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const call: Call = {
      method: init?.method ?? 'GET',
      url,
      path: url.pathname.replace(/^\/gmail\/v1\/users\/me/, ''),
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
      headers: (init?.headers ?? {}) as Record<string, string>,
    };
    calls.push(call);
    return respond(call);
  };
  const api = new GmailApi('https://gmail.googleapis.com', fetcher, 1000);
  const gmail = {
    api,
    withToken: <T>(_userId: string, call: (token: string, api: GmailApi) => Promise<T>) =>
      call(TEST_TOKEN, api),
  } as unknown as GmailService;
  return { gmail, api, calls };
}

/** A raw message split back into its headers (unfolded) and its decoded body. */
export function parseRaw(raw: string) {
  const text = Buffer.from(raw, 'base64url').toString('utf8');
  const [head = '', encoded = ''] = text.split('\r\n\r\n');
  const headers: Record<string, string> = {};
  for (const line of head.replace(/\r\n /g, ' ').split('\r\n')) {
    const at = line.indexOf(': ');
    headers[line.slice(0, at)] = line.slice(at + 2);
  }
  return { text, headers, body: Buffer.from(encoded, 'base64').toString('utf8') };
}
