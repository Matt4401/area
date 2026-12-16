import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ManifestAuth } from '@area/contracts';
import * as oauth from 'oauth4webapi';
import type { Tokens } from './connections.repository.ts';

type OAuth2Auth = Extract<ManifestAuth, { type: 'oauth2' }>;

export interface OAuthSettings {
  /** `OAUTH_ALLOWED_HOSTS`: the only hosts core sends a client secret to. */
  readonly allowedHosts: readonly string[];
  /** Client id and secret of a service, or undefined when it has none. */
  readonly clientFor: (service: string) => { id: string; secret: string } | undefined;
  /** `OAUTH_<SERVICE>_INSTALL_URL`, unchecked: see `OAuthProviders.installUrl`. */
  readonly installUrlFor?: (service: string) => string | undefined;
  /** Tests only: the fake provider speaks plain HTTP on localhost. */
  readonly allowInsecureRequests?: boolean;
}
export const OAUTH_SETTINGS = Symbol('OAUTH_SETTINGS');

/**
 * `OAUTH_<SERVICE>_CLIENT_ID` and `_SECRET` (`<SERVICE>` in upper snake case). Read from the
 * environment directly: their names come from services core learns about at runtime (ENG-EXT),
 * so the startup schema cannot declare them.
 */
export function clientFromEnv(
  service: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): { id: string; secret: string } | undefined {
  const prefix = `OAUTH_${service.toUpperCase().replaceAll('-', '_')}_CLIENT_`;
  const id = env[`${prefix}ID`];
  const secret = env[`${prefix}SECRET`];
  return id && secret ? { id, secret } : undefined;
}

/**
 * `OAUTH_<SERVICE>_INSTALL_URL`: the provider's page where a user chooses what AREA can reach. It
 * names the deployment's own app (`github.com/apps/<app>/…`), so it cannot be in the manifest.
 */
export const installUrlFromEnv = (
  service: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | undefined =>
  env[`OAUTH_${service.toUpperCase().replaceAll('-', '_')}_INSTALL_URL`] || undefined;

/** The provider refused or the exchange failed; `code` is the OAuth2 error code, if any. */
export class OAuthFlowError extends Error {
  override readonly name = 'OAuthFlowError';
  constructor(
    readonly code: string | undefined,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Providers without metadata name themselves in the `iss` of the authorization response
 * (RFC 9207) as they like: GitHub sends `https://github.com/login/oauth`, the folder of its
 * authorize URL, not its origin. Both are this provider; any other value is still refused by
 * `oauth.validateAuthResponse`, which is the mix-up defence `iss` exists for.
 */
export function withKnownIssuer(callback: URL, server: oauth.AuthorizationServer): URL {
  const iss = callback.searchParams.get('iss');
  if (iss === null || !server.authorization_endpoint) return callback;
  const folder = new URL('.', server.authorization_endpoint).href.replace(/\/$/, '');
  if (iss !== folder && iss !== new URL(server.authorization_endpoint).origin) return callback;
  const known = new URL(callback);
  known.searchParams.set('iss', server.issuer);
  return known;
}

/** Longest wait for a provider's token or revocation endpoint. */
const PROVIDER_TIMEOUT_MS = 10_000;

/** One service's OAuth2 provider, ready to use: endpoints checked, client configured. */
export class OAuthProvider {
  constructor(
    readonly service: string,
    private readonly server: oauth.AuthorizationServer,
    private readonly client: oauth.Client,
    private readonly clientAuth: oauth.ClientAuth,
    private readonly scopes: readonly string[],
    private readonly insecure: boolean,
    private readonly extraParams: Readonly<Record<string, string | undefined>> = {},
  ) {}

  /** The provider's consent page for this authorization, with PKCE S256. */
  authorizationUrl(redirectUri: string, state: string, codeChallenge: string): URL {
    const url = new URL(this.server.authorization_endpoint!);
    // First, so the parameters below always win (the manifest schema already refuses them).
    for (const [name, value] of Object.entries(this.extraParams)) {
      if (value !== undefined) url.searchParams.set(name, value);
    }
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', this.client.client_id);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    if (this.scopes.length > 0) url.searchParams.set('scope', this.scopes.join(' '));
    return url;
  }

  /** Exchanges the code of `callback` for tokens. `state` was already matched by the caller. */
  async exchange(
    callback: URL,
    state: string,
    codeVerifier: string,
    redirectUri: string,
  ): Promise<Tokens> {
    let params: URLSearchParams;
    try {
      params = oauth.validateAuthResponse(
        this.server,
        this.client,
        withKnownIssuer(callback, this.server),
        state,
      );
    } catch (error) {
      throw toFlowError(error, 'authorization refused');
    }
    try {
      const response = await oauth.authorizationCodeGrantRequest(
        this.server,
        this.client,
        this.clientAuth,
        params,
        redirectUri,
        codeVerifier,
        this.options(),
      );
      await throwBodyError(response);
      return toTokens(
        await oauth.processAuthorizationCodeResponse(this.server, this.client, response),
      );
    } catch (error) {
      throw toFlowError(error, 'token exchange failed');
    }
  }

  /** New tokens for `refreshToken`. GitHub rotates it: the old one is dead once this succeeds. */
  async refresh(refreshToken: string): Promise<Tokens> {
    try {
      const response = await oauth.refreshTokenGrantRequest(
        this.server,
        this.client,
        this.clientAuth,
        refreshToken,
        this.options(),
      );
      await throwBodyError(response);
      return toTokens(await oauth.processRefreshTokenResponse(this.server, this.client, response));
    } catch (error) {
      throw toFlowError(error, 'refresh failed');
    }
  }

  /** Revokes `token` (RFC 7009). False when the provider declares no revocation endpoint. */
  async revoke(token: string, hint: 'access_token' | 'refresh_token'): Promise<boolean> {
    if (!this.server.revocation_endpoint) return false;
    try {
      const response = await oauth.revocationRequest(
        this.server,
        this.client,
        this.clientAuth,
        token,
        { ...this.options(), additionalParameters: { token_type_hint: hint } },
      );
      await oauth.processRevocationResponse(response);
      return true;
    } catch (error) {
      throw toFlowError(error, 'revocation failed');
    }
  }

  /** The connector waits for the reply: a provider that hangs must not hold the row lock. */
  private options() {
    return {
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      ...(this.insecure ? { [oauth.allowInsecureRequests]: true } : {}),
    };
  }
}

/** Builds providers from manifests and the environment (ADR-0023). */
@Injectable()
export class OAuthProviders {
  private readonly logger = new Logger('OAuthProviders');

  constructor(@Inject(OAUTH_SETTINGS) private readonly settings: OAuthSettings) {}

  /**
   * Where users of `service` choose what AREA can reach, or undefined. Users are sent there, so it
   * obeys the rule of the other endpoints: `https`, on a host of `OAUTH_ALLOWED_HOSTS`.
   */
  installUrl(service: string): string | undefined {
    const value = this.settings.installUrlFor?.(service);
    if (value === undefined) return undefined;
    const url = URL.canParse(value) ? new URL(value) : undefined;
    if (url?.protocol === 'https:' && this.settings.allowedHosts.includes(url.hostname)) {
      return url.toString();
    }
    this.logger.warn(`${service}: the install URL is not https or not in OAUTH_ALLOWED_HOSTS`);
    return undefined;
  }

  /** The provider of `service`, or why it cannot be connected (for the operator's log). */
  resolve(service: string, auth: OAuth2Auth): OAuthProvider | { problem: string } {
    const urls = [auth.authorizationUrl, auth.tokenUrl, auth.revocationUrl].filter(
      (url): url is string => url !== undefined,
    );
    for (const url of urls.map((u) => new URL(u))) {
      if (url.protocol !== 'https:' && !this.settings.allowInsecureRequests) {
        return { problem: `${url.origin} is not https` };
      }
      if (!this.settings.allowedHosts.includes(url.hostname)) {
        return { problem: `${url.hostname} is not in OAUTH_ALLOWED_HOSTS` };
      }
    }
    const client = this.settings.clientFor(service);
    if (!client) {
      const name = service.toUpperCase().replaceAll('-', '_');
      return { problem: `OAUTH_${name}_CLIENT_ID and OAUTH_${name}_CLIENT_SECRET are not set` };
    }
    return new OAuthProvider(
      service,
      {
        // Providers like GitHub publish no metadata: the origin stands in (see `withKnownIssuer`).
        issuer: new URL(auth.authorizationUrl).origin,
        authorization_endpoint: auth.authorizationUrl,
        token_endpoint: auth.tokenUrl,
        ...(auth.revocationUrl ? { revocation_endpoint: auth.revocationUrl } : {}),
      },
      { client_id: client.id },
      oauth.ClientSecretPost(client.secret),
      auth.scopes,
      this.settings.allowInsecureRequests ?? false,
      auth.authorizationParams,
    );
  }
}

const seconds = (value: unknown) =>
  typeof value === 'number' && value > 0 ? new Date(Date.now() + value * 1000) : null;

function toTokens(response: oauth.TokenEndpointResponse): Tokens {
  return {
    accessToken: response.access_token,
    accessTokenExpiresAt: seconds(response.expires_in),
    refreshToken: response.refresh_token ?? null,
    // Not in RFC 6749; GitHub sends it with expiring user tokens.
    refreshTokenExpiresAt: seconds(response['refresh_token_expires_in']),
    // GitHub separates scopes with commas, RFC 6749 with spaces.
    scopes: (response.scope ?? '').split(/[\s,]+/).filter(Boolean),
  };
}

/**
 * GitHub answers a bad code or refresh token with HTTP 200 and `{ "error": ... }`, which
 * oauth4webapi reports without the code. Reads it first, so `bad_refresh_token` is recognized.
 */
async function throwBodyError(response: Response): Promise<void> {
  if (response.status !== 200) return;
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => undefined);
  const code = (body as { error?: unknown } | undefined)?.error;
  if (typeof code === 'string') throw new OAuthFlowError(code, code);
}

/** Keeps the OAuth2 error code, never a response body (it could hold a token). */
function toFlowError(error: unknown, message: string): OAuthFlowError {
  if (error instanceof OAuthFlowError)
    return new OAuthFlowError(error.code, `${message}: ${error.code}`);
  if (
    error instanceof oauth.AuthorizationResponseError ||
    error instanceof oauth.ResponseBodyError
  ) {
    return new OAuthFlowError(error.error, `${message}: ${error.error}`);
  }
  return new OAuthFlowError(undefined, `${message}: ${(error as Error).name}`);
}
