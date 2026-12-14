import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Principal } from './authenticator.ts';

export const IS_PUBLIC = Symbol('IS_PUBLIC');

/** Where the guard leaves the principal on the request. */
export const PRINCIPAL = Symbol('PRINCIPAL');

export interface AuthenticatedRequest {
  [PRINCIPAL]?: Principal;
}

/**
 * The {@link Principal} the guard found for this request, or undefined (public route, or before
 * the guard ran). For code that sees the raw request, e.g. a rate limiter keyed by user.
 */
export const principalOf = (request: object): Principal | undefined =>
  (request as AuthenticatedRequest)[PRINCIPAL];

/** Opens a route, or every route of a controller, to anonymous requests. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/**
 * The {@link Principal} of the request. Only on protected routes: on a `@Public()` route
 * there is none, and using it there is a programming error (500), not a 401.
 */
export const CurrentUser = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const principal = context.switchToHttp().getRequest<AuthenticatedRequest>()[PRINCIPAL];
  if (!principal) {
    throw new Error('@CurrentUser() used on a route the AuthGuard did not authenticate');
  }
  return principal;
});
