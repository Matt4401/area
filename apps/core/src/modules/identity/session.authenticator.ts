import { Inject, Injectable } from '@nestjs/common';
import type { Authenticator, Principal, RequestHeaders } from '@area/auth-kit';
import type { Auth } from './auth.ts';
import { AUTH } from './identity.tokens.ts';

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/**
 * auth-kit adapter inside `core` (ADR-0019): a session cookie (web) or a signed Bearer token
 * (Android) becomes a Principal through Better Auth's database sessions. Once identity is its
 * own service, the JWT adapter (#131) replaces it; modules do not change.
 */
@Injectable()
export class SessionAuthenticator implements Authenticator {
  constructor(@Inject(AUTH) private readonly auth: Auth) {}

  async authenticate(headers: RequestHeaders): Promise<Principal | null> {
    const cookie = first(headers.cookie);
    const authorization = first(headers.authorization);
    if (!cookie && !authorization) return null;
    // Only the credentials: nothing else of the request reaches Better Auth.
    const credentials = new Headers();
    if (cookie) credentials.set('cookie', cookie);
    if (authorization) credentials.set('authorization', authorization);
    try {
      const session = await this.auth.api.getSession({ headers: credentials });
      return session ? { userId: session.user.id } : null;
    } catch {
      // A malformed cookie or header is a missing session, not a server error.
      return null;
    }
  }
}
