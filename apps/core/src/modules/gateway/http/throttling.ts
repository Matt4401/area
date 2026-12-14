import type { ThrottlerOptions } from '@nestjs/throttler';
import { principalOf } from '@area/auth-kit';

/**
 * Budget per signed-in user, for routes that call a third-party service with the user's token
 * (#170): a client must not make core hammer the service on their behalf. Counted only for
 * authenticated requests; a route sets its own limit with `@Throttle({ user: ... })`.
 * In memory, like the login limits: per core instance.
 */
export const USER_THROTTLER: ThrottlerOptions = {
  name: 'user',
  ttl: 60_000,
  limit: 60,
  getTracker: (req) => `user:${principalOf(req)?.userId ?? ''}`,
  skipIf: (context) => principalOf(context.switchToHttp().getRequest<object>()) === undefined,
};
