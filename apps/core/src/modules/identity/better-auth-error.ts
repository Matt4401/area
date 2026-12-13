import { APIError } from 'better-auth/api';

/**
 * The `code` of a Better Auth API error (`TOKEN_EXPIRED`, `EMAIL_NOT_VERIFIED`…), which the
 * controllers map to our own codes; undefined for any other error.
 */
export function betterAuthCode(error: unknown): string | undefined {
  return error instanceof APIError
    ? (error.body as { code?: string } | undefined)?.code
    : undefined;
}
