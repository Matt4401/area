import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AUTHENTICATOR, type Authenticator, type RequestHeaders } from './authenticator.ts';
import { type AuthenticatedRequest, IS_PUBLIC, PRINCIPAL } from './decorators.ts';

/**
 * Global guard: every HTTP route needs a principal unless it is `@Public()`.
 *
 * Fails with a bare `UnauthorizedException`: the app's exception filter gives it the common
 * error format, so the kit stays usable by any service. Non-HTTP handlers (broker consumers)
 * pass through: service-to-service trust is not a user session.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(AUTHENTICATOR) private readonly authenticator: Authenticator,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest & { headers: RequestHeaders }>();
    const principal = await this.authenticator.authenticate(request.headers);
    if (!principal) throw new UnauthorizedException();
    request[PRINCIPAL] = principal;
    return true;
  }
}
