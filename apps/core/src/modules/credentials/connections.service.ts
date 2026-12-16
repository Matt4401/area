import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@area/config';
import {
  type ConnectionResult,
  type ConnectionsResponse,
  type ManifestAuth,
  serviceName,
} from '@area/contracts';
import * as oauth from 'oauth4webapi';
import { CatalogReader } from '#modules/catalog/catalog.reader.ts';
import { API_PREFIX } from '#modules/gateway/http/api-prefix.ts';
import { ConnectionsRepository } from './connections.repository.ts';
import { OAuthFlowError, OAuthProvider, OAuthProviders } from './oauth-providers.ts';
import { PendingAuthorizations } from './pending-authorizations.repository.ts';
import { TokenDecryptionError } from './token-cipher.ts';

type OAuth2Auth = Extract<ManifestAuth, { type: 'oauth2' }>;

const unknownService = () =>
  new NotFoundException({ code: 'unknown_service', message: 'No such OAuth2 service' });

/**
 * Connecting and disconnecting a service with the OAuth2 authorization code flow and PKCE
 * (ADR-0023). Tokens go straight from the provider's response to the encrypted store.
 */
@Injectable()
export class Connections {
  private readonly logger = new Logger('Connections');
  private readonly publicUrl: string;

  constructor(
    private readonly catalog: CatalogReader,
    private readonly providers: OAuthProviders,
    private readonly connections: ConnectionsRepository,
    private readonly pending: PendingAuthorizations,
    config: ConfigService,
  ) {
    this.publicUrl = new URL(config.getOrThrow<string>('PUBLIC_URL')).origin;
  }

  /** Every OAuth2 service of the catalogue, with the user's status. */
  async list(userId: string): Promise<ConnectionsResponse> {
    const statuses = await this.connections.statuses(userId);
    const connections: ConnectionsResponse['connections'] = [];
    for (const { manifest } of await this.catalog.services()) {
      const auth = manifest.auth as ManifestAuth;
      if (auth.type !== 'oauth2') continue;
      const installUrl = this.providers.installUrl(manifest.name);
      connections.push({
        service: manifest.name,
        status: statuses.get(manifest.name) ?? 'not_connected',
        connectable: this.providers.resolve(manifest.name, auth) instanceof OAuthProvider,
        ...(installUrl ? { installUrl } : {}),
      });
    }
    return { connections };
  }

  /** Starts an authorization: the provider's consent page to send the user to. */
  async authorize(userId: string, service: string): Promise<URL> {
    const provider = this.connectable(service, await this.auth(service));
    const state = oauth.generateRandomState();
    const verifier = oauth.generateRandomCodeVerifier();
    await this.pending.start(state, userId, service, verifier);
    return provider.authorizationUrl(
      this.redirectUri(service),
      state,
      await oauth.calculatePKCECodeChallenge(verifier),
    );
  }

  /**
   * Finishes an authorization from the provider's redirect to `callback`, and answers the page to
   * send the user to. Never throws for a bad callback: the result goes back to the web page.
   *
   * On a first connection, a service with an install URL goes there instead: connecting the
   * account alone would show the user an empty list. A reconnection keeps what was chosen.
   */
  async callback(userId: string, service: string, callback: URL): Promise<string> {
    const known = (await this.connections.statuses(userId)).has(service);
    const result = await this.finish(userId, service, callback);
    const installUrl =
      result === 'connected' && !known ? this.providers.installUrl(service) : undefined;
    return installUrl ?? this.webResult(service, result);
  }

  private async finish(userId: string, service: string, callback: URL): Promise<ConnectionResult> {
    const state = callback.searchParams.get('state');
    const verifier = state ? await this.pending.consume(state, userId, service) : undefined;
    // Missing, expired, reused, foreign or forged: nothing is exchanged or stored.
    if (!state || !verifier) return 'invalid_state';

    const auth = await this.auth(service).catch(() => undefined);
    const provider = auth && this.providers.resolve(service, auth);
    if (!(provider instanceof OAuthProvider)) return 'exchange_failed';
    try {
      const tokens = await provider.exchange(callback, state, verifier, this.redirectUri(service));
      await this.connections.save(userId, service, tokens);
      return 'connected';
    } catch (error) {
      if (!(error instanceof OAuthFlowError)) throw error;
      if (error.code === 'access_denied') return 'access_denied';
      this.logger.warn(`${service}: ${error.message}`);
      return 'exchange_failed';
    }
  }

  /** Revokes at the provider when it supports RFC 7009, then always deletes the tokens. */
  async disconnect(userId: string, service: string): Promise<void> {
    if (!serviceName.safeParse(service).success) return;
    const connection = await this.connections.find(userId, service).catch((error: unknown) => {
      if (error instanceof TokenDecryptionError) return undefined;
      throw error;
    });
    const auth = connection && (await this.auth(service).catch(() => undefined));
    const provider = auth && this.providers.resolve(service, auth);
    if (connection && provider instanceof OAuthProvider) {
      const [token, hint] = connection.refreshToken
        ? ([connection.refreshToken, 'refresh_token'] as const)
        : ([connection.accessToken, 'access_token'] as const);
      await provider.revoke(token, hint).catch((error: unknown) => {
        // The tokens go anyway: AREA stops using them whatever the provider says.
        this.logger.warn(`${service}: ${(error as Error).message}`);
      });
    }
    await this.connections.delete(userId, service);
  }

  /** The service's OAuth2 settings, or 404 for anything else. */
  private async auth(service: string): Promise<OAuth2Auth> {
    if (!serviceName.safeParse(service).success) throw unknownService();
    const auth = (await this.catalog.service(service))?.manifest.auth as ManifestAuth | undefined;
    if (auth?.type !== 'oauth2') throw unknownService();
    return auth;
  }

  private connectable(service: string, auth: OAuth2Auth): OAuthProvider {
    const provider = this.providers.resolve(service, auth);
    if (provider instanceof OAuthProvider) return provider;
    this.logger.warn(`${service} is not connectable: ${provider.problem}`);
    throw new ConflictException({
      code: 'not_connectable',
      message: 'This service cannot be connected on this server',
    });
  }

  private redirectUri(service: string): string {
    return `${this.publicUrl}/${API_PREFIX}/connections/${service}/callback`;
  }

  /** The web page the callback sends the user back to. */
  private webResult(service: string, result: ConnectionResult): string {
    const url = new URL('/connections', this.publicUrl);
    url.searchParams.set('service', service);
    url.searchParams.set('result', result);
    return url.toString();
  }
}
