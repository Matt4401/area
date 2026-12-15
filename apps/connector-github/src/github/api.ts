import { ReactionError } from '@area/connector-kit';

export interface ApiResponse<T = unknown> {
  readonly status: number;
  readonly data: T;
  /** Set when a conditional request found nothing new; `data` is then `null`. */
  readonly notModified: boolean;
  readonly etag: string | undefined;
}

export interface RequestOptions {
  readonly query?: Readonly<Record<string, string | number>>;
  readonly body?: unknown;
  /** Sent as `If-None-Match`: a `304` costs no rate limit. */
  readonly etag?: string;
}

const API_VERSION = '2022-11-28';
/** How long to pause after a rate limit that names no delay, and the longest pause we accept. */
const DEFAULT_PAUSE_MS = 60_000;
const MAX_PAUSE_MS = 3_600_000;

/**
 * A failed call. It is a `ReactionError` for `handleReactionJob`, and carries `status` and
 * `retryAfterMs` for `handlePollTick`: a `401` reports the token as rejected, a delay pauses the
 * ticks until GitHub lets us in again (ADR-0025).
 */
export class GitHubError extends ReactionError {
  constructor(
    code: string,
    message: string,
    retryable: boolean,
    readonly status?: number,
    readonly retryAfterMs?: number,
  ) {
    super(code, message, retryable);
    this.name = 'GitHubError';
  }
}

/** The pause GitHub asks for: `Retry-After` in seconds, or the time the limit resets. */
function pauseOf(headers: Headers, now = Date.now()): number {
  const retryAfter = Number(headers.get('retry-after'));
  const reset = Number(headers.get('x-ratelimit-reset'));
  const ms =
    Number.isFinite(retryAfter) && retryAfter > 0
      ? retryAfter * 1000
      : Number.isFinite(reset) && reset > 0
        ? reset * 1000 - now
        : DEFAULT_PAUSE_MS;
  return Math.min(Math.max(ms, 1000), MAX_PAUSE_MS);
}

/** What a failed answer means for the engine: retry later, or fail at once. */
function failure(status: number, headers: Headers): GitHubError {
  const exhausted = headers.get('x-ratelimit-remaining') === '0' || headers.has('retry-after');
  if (status === 429 || (status === 403 && exhausted)) {
    return new GitHubError(
      'rate_limited',
      'GitHub is rate limiting us',
      true,
      status,
      pauseOf(headers),
    );
  }
  if (status >= 500) {
    return new GitHubError('github_unavailable', `GitHub answered ${status}`, true, status);
  }
  if (status === 401) {
    return new GitHubError('token_revoked', 'GitHub refused the access token', false, status);
  }
  // 403 without a limit, 404, 422 and the other 4xx: asking again gives the same answer.
  return new GitHubError('github_rejected', `GitHub answered ${status}`, false, status);
}

/**
 * A thin client over the GitHub REST API (#265). The access token comes with every call and is
 * never kept. Errors carry a short code and a fixed message: no token, no response body, no
 * address leaves this class.
 */
export class GitHubApi {
  constructor(
    private readonly baseUrl: string = 'https://api.github.com',
    private readonly fetcher: typeof fetch = fetch,
    private readonly timeoutMs: number = 10_000,
  ) {}

  async request<T = unknown>(
    token: string,
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    options: RequestOptions = {},
  ): Promise<ApiResponse<T>> {
    const base = new URL(this.baseUrl);
    const url = new URL(path, base);
    // A path made from user data must not send the token to another host.
    if (!path.startsWith('/') || url.origin !== base.origin) {
      throw new ReactionError('invalid_parameter', 'the request path is not valid', false);
    }
    for (const [key, value] of Object.entries(options.query ?? {})) {
      url.searchParams.set(key, String(value));
    }

    let response: Response;
    try {
      response = await this.fetcher(url, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          accept: 'application/vnd.github+json',
          'x-github-api-version': API_VERSION,
          'user-agent': 'area-connector-github',
          ...(options.etag ? { 'if-none-match': options.etag } : {}),
          ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: 'error',
      });
    } catch {
      // Timeout, DNS, reset: the error text may name the URL, so only a fixed message leaves.
      throw new GitHubError('github_unavailable', 'GitHub could not be reached', true);
    }

    const etag = response.headers.get('etag') ?? undefined;
    if (response.status === 304) return { status: 304, data: null as T, notModified: true, etag };
    if (!response.ok) throw failure(response.status, response.headers);
    if (response.status === 204) return { status: 204, data: null as T, notModified: false, etag };
    try {
      return {
        status: response.status,
        data: (await response.json()) as T,
        notModified: false,
        etag,
      };
    } catch {
      throw new GitHubError('github_unavailable', 'GitHub sent an unreadable answer', true);
    }
  }
}
