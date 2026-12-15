import { problemDetails, type ProblemDetails } from '@area/contracts';
import createClient from 'openapi-fetch';
import type { paths } from './schema';

/**
 * Typed client for core's API (#120, ADR-0003). Paths, parameters and bodies
 * come from the generated schema: a call to a route or a field that core does
 * not serve fails `typecheck`. Same origin, so the session cookie is sent.
 */
export const api = createClient<paths>({
  // Absolute, so Request accepts it outside a browser page too (tests).
  baseUrl: globalThis.location?.origin ?? '',
  credentials: 'same-origin',
  // Looked up on each call, so tests can stub the global fetch.
  fetch: (request) => globalThis.fetch(request),
});

/** A failed API call, with the common error body (RFC 9457) when core sent one. */
export class ApiError extends Error {
  readonly status: number;
  /** Stable reason to branch on, e.g. `invalid_credentials`; `unknown` without a problem body. */
  readonly code: string;
  readonly problem: ProblemDetails | undefined;

  constructor(status: number, problem: ProblemDetails | undefined) {
    super(problem?.detail ?? problem?.title ?? `HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = problem?.code ?? 'unknown';
    this.problem = problem;
  }

  static from(response: Response, body: unknown): ApiError {
    const parsed = problemDetails.safeParse(body);
    return new ApiError(response.status, parsed.success ? parsed.data : undefined);
  }
}

interface FetchResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/**
 * Returns the data of a successful call and throws an `ApiError` otherwise,
 * so query and mutation functions only handle the happy path.
 */
export async function unwrap<T>(call: Promise<FetchResult<T>>): Promise<T> {
  const { data, error, response } = await call;
  if (!response.ok || error !== undefined) throw ApiError.from(response, error);
  return data as T;
}
