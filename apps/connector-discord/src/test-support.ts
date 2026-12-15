import { DiscordApi } from './discord/api.ts';
import { DiscordService } from './discord/discord.service.ts';

/** A fixed fake bot token: tests check it never leaks. */
export const BOT_TOKEN = 'bot-token-secret-123';

/** A JSON answer as Discord would send it. */
export const answer = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

export interface Call {
  method: string;
  url: URL;
  body: Record<string, unknown> | undefined;
  headers: Record<string, string>;
}

/** A Discord service whose API answers from `respond`, recording every call. */
export function fakeDiscord(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const call: Call = {
      method: init?.method ?? 'GET',
      url: new URL(String(input)),
      body:
        typeof init?.body === 'string'
          ? (JSON.parse(init.body) as Record<string, unknown>)
          : undefined,
      headers: (init?.headers ?? {}) as Record<string, string>,
    };
    calls.push(call);
    return respond(call);
  };
  const api = new DiscordApi(BOT_TOKEN, 'https://discord.test/api/v10', fetcher, 1000);
  return { discord: new DiscordService(api), api, calls };
}

/** Snowflake-shaped ids for tests: `id(5)` is `100000000000000005`. */
export const id = (n: number | bigint) => (100_000_000_000_000_000n + BigInt(n)).toString();
