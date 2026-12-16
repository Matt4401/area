import { jobLog, ReactionError } from '@area/connector-kit';

/**
 * A failure of the Discord API, with the code and retryability the engine acts on (#280).
 * `retryAfterMs` is set on a `429`: how long Discord asked us to wait.
 */
export class DiscordError extends ReactionError {
  readonly retryAfterMs: number | undefined;

  constructor(code: string, message: string, retryable: boolean, retryAfterMs?: number) {
    super(code, message, retryable);
    this.retryAfterMs = retryAfterMs;
  }
}

export interface RequestOptions {
  readonly query?: Readonly<Record<string, string | number>>;
  readonly body?: unknown;
  /** Asks as the user who connected Discord, with their access token, instead of as the bot. */
  readonly userToken?: string;
}

/** Discord's JSON error codes we tell apart (https://discord.com/developers/docs/topics/opcodes-and-status-codes). */
const CANNOT_DM_USER = 50007;
const TOO_MANY_PINS = 30003;

/** Parts of a Discord error body we read: never its text, which is not ours to log. */
interface ErrorBody {
  code?: unknown;
  retry_after?: unknown;
}

async function errorBody(response: Response): Promise<ErrorBody> {
  try {
    const body: unknown = await response.json();
    return typeof body === 'object' && body !== null ? (body as ErrorBody) : {};
  } catch {
    return {};
  }
}

/** Seconds Discord asked us to wait, from the body or the `Retry-After` header, in ms. */
function retryAfterMs(body: ErrorBody, headers: Headers): number | undefined {
  const seconds =
    typeof body.retry_after === 'number' ? body.retry_after : Number(headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : undefined;
}

/** What a failed answer means for the engine: retry later, or fail at once (#280). */
async function failure(response: Response, asUser: boolean): Promise<DiscordError> {
  const { status } = response;
  const body = await errorBody(response);
  if (status === 429) {
    const wait = retryAfterMs(body, response.headers);
    const after = wait === undefined ? '' : `, retry after ${wait} ms`;
    return new DiscordError('rate_limited', `Discord is rate limiting us${after}`, true, wait);
  }
  if (status >= 500) {
    return new DiscordError('discord_unavailable', `Discord answered ${status}`, true);
  }
  if (status === 401 && asUser) {
    return new DiscordError('token_revoked', 'Discord refused the access token', false);
  }
  if (status === 401) {
    return new DiscordError('bot_token_invalid', 'Discord refused the bot token', false);
  }
  if (status === 403 && body.code === CANNOT_DM_USER) {
    return new DiscordError('dm_closed', 'this member does not accept direct messages', false);
  }
  if (status === 403) {
    return new DiscordError('missing_permission', 'the bot lacks a permission for this', false);
  }
  if (status === 404) {
    return new DiscordError(
      'unknown_target',
      'Discord does not know this channel, message or user',
      false,
    );
  }
  if (body.code === TOO_MANY_PINS) {
    return new DiscordError('pins_full', 'this channel has no room for another pin', false);
  }
  // 400 and the other 4xx: asking again gives the same answer.
  return new DiscordError('discord_rejected', `Discord answered ${status}`, false);
}

/** A path made of fixed segments and validated ids: no dot, no query, no other host. */
const SAFE_PATH = /^(?:\/[A-Za-z0-9@_-]+)+$/;

/**
 * A thin client over the Discord REST API, authenticated as the AREA bot (#280), or as a user to
 * read which servers they manage. Errors carry a
 * short code and a fixed message: no token, no response body, no address leaves this class.
 */
export class DiscordApi {
  // Plain fields, no parameter properties: the dev scripts load this file with Node's type stripping.
  readonly #botToken: string;
  readonly #base: URL;
  readonly #fetcher: typeof fetch;
  readonly #timeoutMs: number;

  constructor(
    botToken: string,
    baseUrl = 'https://discord.com/api/v10',
    fetcher: typeof fetch = fetch,
    timeoutMs = 10_000,
  ) {
    this.#botToken = botToken;
    this.#base = new URL(baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl);
    this.#fetcher = fetcher;
    this.#timeoutMs = timeoutMs;
  }

  /** Answers the parsed JSON body, or `null` for a `204`. */
  async request<T = unknown>(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    options: RequestOptions = {},
  ): Promise<T> {
    if (!SAFE_PATH.test(path)) {
      throw new DiscordError('invalid_parameter', 'the request path is not valid', false);
    }
    const url = new URL(this.#base.href + path);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      url.searchParams.set(key, String(value));
    }

    // Debug log of a re-run attempt (#230): method, host and path only, never the query string.
    const target = `${method} ${url.host}${url.pathname}`;
    const sentAt = Date.now();
    let response: Response;
    try {
      response = await this.#fetcher(url, {
        method,
        headers: {
          authorization:
            options.userToken === undefined
              ? `Bot ${this.#botToken}`
              : `Bearer ${options.userToken}`,
          // Discord asks bots for this exact shape.
          'user-agent': 'DiscordBot (area-connector-discord, 0.1.0)',
          ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(this.#timeoutMs),
        redirect: 'error',
      });
    } catch {
      // Timeout, DNS, reset: the error text may name the URL, so only a fixed message leaves.
      jobLog(`${target} → no answer after ${Date.now() - sentAt} ms`);
      throw new DiscordError('discord_unavailable', 'Discord could not be reached', true);
    }

    jobLog(`${target} → HTTP ${response.status} in ${Date.now() - sentAt} ms`);
    if (!response.ok) throw await failure(response, options.userToken !== undefined);
    if (response.status === 204) return null as T;
    try {
      return (await response.json()) as T;
    } catch {
      throw new DiscordError('discord_unavailable', 'Discord sent an unreadable answer', true);
    }
  }
}
