import type { ThrottlerModuleOptions, ThrottlerOptions } from '@nestjs/throttler';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * The account a request is about: the login `identifier`, else the `email` (register, resend).
 * Lower-cased and trimmed: `Ada@Example.test` and `ada@example.test` share a budget.
 */
const identifierOf = (req: Record<string, unknown>) => {
  const body = req.body as { identifier?: unknown; email?: unknown } | undefined;
  const value = body?.identifier ?? body?.email;
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
};

/**
 * Limits on the identity routes (SEC-AUTH, ADR-0021): Better Auth's own limiter lives in its HTTP
 * router, which our controllers bypass. Two budgets, both must hold:
 * - per client IP (Fastify's `request.ip`, the address Traefik saw), against one client trying
 *   many accounts;
 * - per account, against many clients guessing one account's password.
 * In memory: fine for one core instance, a shared store is needed once core scales out.
 */
export const LOGIN_THROTTLERS: ThrottlerOptions[] = [
  { name: 'ip', ttl: MINUTE, limit: 20 },
  {
    name: 'account',
    ttl: 15 * MINUTE,
    limit: 10,
    getTracker: (req) => `account:${identifierOf(req)}`,
    skipIf: (context) => identifierOf(context.switchToHttp().getRequest()) === '',
  },
];

/**
 * `@Throttle()` override for the routes that send a confirmation mail (register, resend), against
 * mail bombing and account squatting: per client IP and per address, per hour.
 */
export const MAIL_SENDING_LIMITS = {
  ip: { limit: 10, ttl: HOUR },
  account: { limit: 3, ttl: HOUR },
};

/** Module options: the limits, and the `detail` of the 429 (default: `ThrottlerException: ...`). */
export const LOGIN_THROTTLING: ThrottlerModuleOptions = {
  throttlers: LOGIN_THROTTLERS,
  errorMessage: 'Too many attempts, try again later',
};
