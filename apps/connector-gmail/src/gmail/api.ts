import { jobLog, ReactionError } from '@area/connector-kit';

export type QueryValue = string | number | readonly string[];

export interface RequestOptions {
  /** An array value repeats the key, as `metadataHeaders=From&metadataHeaders=To`. */
  readonly query?: Readonly<Record<string, QueryValue | undefined>>;
  readonly body?: unknown;
}

/** How long to pause after a rate limit that names no delay, and the longest pause we accept. */
const DEFAULT_PAUSE_MS = 60_000;
const MAX_PAUSE_MS = 3_600_000;

/** Reasons Google gives for a 403 that is a rate limit: asking later can succeed. */
const RATE_LIMIT_REASONS = new Set([
  'rateLimitExceeded',
  'userRateLimitExceeded',
  'RATE_LIMIT_EXCEEDED',
]);
/** Reasons for a 403 that asking again will not change: a scope or the API is missing. */
const FORBIDDEN_REASONS = new Set([
  'insufficientPermissions',
  'accessNotConfigured',
  'ACCESS_TOKEN_SCOPE_INSUFFICIENT',
  'SERVICE_DISABLED',
]);

/**
 * A failed call. It is a `ReactionError` for `handleReactionJob`, and carries `status` and
 * `retryAfterMs` for `handlePollTick`: a `401` reports the token as rejected, a delay pauses the
 * ticks (ADR-0025).
 */
export class GmailError extends ReactionError {
  constructor(
    code: string,
    message: string,
    retryable: boolean,
    readonly status?: number,
    readonly retryAfterMs?: number,
  ) {
    super(code, message, retryable);
    this.name = 'GmailError';
  }
}

/**
 * The `reason`s of a Google error body, from both shapes Google sends: the legacy
 * `error.errors[].reason` and the `error.details[].reason` of an `ErrorInfo`. Read only to pick a
 * code: nothing of the body leaves this file.
 */
export function reasonsOf(body: unknown): Set<string> {
  const error = (body as { error?: { errors?: unknown; details?: unknown } } | null)?.error;
  const reasons = new Set<string>();
  for (const list of [error?.errors, error?.details]) {
    if (!Array.isArray(list)) continue;
    for (const item of list as { reason?: unknown }[]) {
      if (typeof item?.reason === 'string') reasons.add(item.reason);
    }
  }
  return reasons;
}

/** The pause Google asks for in `Retry-After` (seconds), or a minute. */
function pauseOf(headers: Headers): number {
  const seconds = Number(headers.get('retry-after'));
  const ms = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : DEFAULT_PAUSE_MS;
  return Math.min(Math.max(ms, 1000), MAX_PAUSE_MS);
}

/** What a failed answer means for the engine (#274): retry later, or fail at once. */
export function failure(status: number, headers: Headers, body: unknown): GmailError {
  const reasons = reasonsOf(body);
  const has = (set: Set<string>) => [...reasons].some((reason) => set.has(reason));
  if (status === 429 || (status === 403 && has(RATE_LIMIT_REASONS))) {
    return new GmailError(
      'rate_limited',
      'Gmail is rate limiting us',
      true,
      status,
      pauseOf(headers),
    );
  }
  if (status >= 500) {
    return new GmailError('gmail_unavailable', `Gmail answered ${status}`, true, status);
  }
  if (status === 401) {
    return new GmailError('token_revoked', 'Google refused the access token', false, status);
  }
  if (status === 403 && has(FORBIDDEN_REASONS)) {
    return new GmailError(
      'gmail_forbidden',
      'Gmail refused: a scope or the Gmail API is missing',
      false,
      status,
    );
  }
  if (status === 404)
    return new GmailError('not_found', 'Gmail found nothing there', false, status);
  return new GmailError('gmail_rejected', `Gmail answered ${status}`, false, status);
}

/**
 * A thin client over the Gmail REST API (#274), on the signed-in user's mailbox (`users/me`).
 * The access token comes with every call and is never kept. Errors carry a short code and a
 * fixed message: no token, no response body, no address leaves this class.
 */
export class GmailApi {
  constructor(
    private readonly baseUrl: string = 'https://gmail.googleapis.com',
    private readonly fetcher: typeof fetch = fetch,
    private readonly timeoutMs: number = 10_000,
  ) {}

  /** Calls `/gmail/v1/users/me/<path>`; `path` starts with `/`. */
  async request<T = unknown>(
    token: string,
    method: 'GET' | 'POST',
    path: string,
    options: RequestOptions = {},
  ): Promise<T> {
    const base = new URL(this.baseUrl);
    const url = new URL(`/gmail/v1/users/me${path}`, base);
    // A path made from user data must not walk out of the mailbox nor send the token elsewhere.
    if (
      !path.startsWith('/') ||
      url.origin !== base.origin ||
      !url.pathname.startsWith('/gmail/v1/users/me/')
    ) {
      throw new ReactionError('invalid_parameter', 'the request path is not valid', false);
    }
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value === undefined) continue;
      if (Array.isArray(value)) for (const item of value) url.searchParams.append(key, item);
      else url.searchParams.set(key, String(value));
    }

    // Debug log of a re-run attempt (#230): method, host and path only, never the query string.
    const target = `${method} ${url.host}${url.pathname}`;
    const sentAt = Date.now();
    let response: Response;
    try {
      response = await this.fetcher(url, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          accept: 'application/json',
          ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: 'error',
      });
    } catch {
      // Timeout, DNS, reset: the error text may name the URL, so only a fixed message leaves.
      jobLog(`${target} → no answer after ${Date.now() - sentAt} ms`);
      throw new GmailError('gmail_unavailable', 'Gmail could not be reached', true);
    }

    jobLog(`${target} → HTTP ${response.status} in ${Date.now() - sentAt} ms`);
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      throw failure(response.status, response.headers, body);
    }
    if (response.status === 204) return null as T;
    try {
      return (await response.json()) as T;
    } catch {
      throw new GmailError('gmail_unavailable', 'Gmail sent an unreadable answer', true);
    }
  }
}
