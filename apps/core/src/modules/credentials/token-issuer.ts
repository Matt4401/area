import { Injectable, Logger } from '@nestjs/common';
import type { ManifestAuth, Message } from '@area/contracts';
import { type Db, type DbTransaction, InjectDb } from '@area/db';
import { CatalogReader } from '#modules/catalog/catalog.reader.ts';
import { type Connection, ConnectionsRepository } from './connections.repository.ts';
import { OAuthFlowError, OAuthProvider, OAuthProviders } from './oauth-providers.ts';
import { TokenDecryptionError } from './token-cipher.ts';

export type TokenReply = Message<'token.reply.v1'>['payload'];

/** A token with less than this left is refreshed before it is handed out. */
export const REFRESH_MARGIN_MS = 5 * 60_000;
/** How long a connector may use a token the provider says never expires. */
const NO_EXPIRY_LIFETIME_MS = 60 * 60_000;
/** Refresh errors that mean the grant is gone: the user must reconnect. */
const GRANT_GONE = new Set(['invalid_grant', 'bad_refresh_token']);

const failed = (code: 'not_connected' | 'refresh_failed' | 'revoked'): TokenReply => ({
  status: 'error',
  code,
});

/**
 * Hands a connector a valid access token for a user (token RPC, ADR-0023), refreshing it first
 * when it is about to expire. The reply is never logged nor stored.
 */
@Injectable()
export class TokenIssuer {
  private readonly logger = new Logger('TokenIssuer');

  constructor(
    @InjectDb('credentials') private readonly db: Db,
    private readonly connections: ConnectionsRepository,
    private readonly catalog: CatalogReader,
    private readonly providers: OAuthProviders,
  ) {}

  async issue(userId: string, service: string, now = new Date()): Promise<TokenReply> {
    try {
      // One transaction per request: the row lock serializes refreshes of one connection.
      return await this.db.transaction((tx) => this.issueIn(tx, userId, service, now));
    } catch (error) {
      if (!(error instanceof TokenDecryptionError)) throw error;
      // A missing key or altered row: the operator must act, the connector may retry later.
      this.logger.error(`${service}: stored tokens cannot be decrypted (${error.message})`);
      return failed('refresh_failed');
    }
  }

  private async issueIn(
    tx: DbTransaction,
    userId: string,
    service: string,
    now: Date,
  ): Promise<TokenReply> {
    const connection = await this.connections.findForUpdate(tx, userId, service);
    if (!connection) return failed('not_connected');
    if (connection.status === 'revoked') return failed('revoked');
    if (!expiresSoon(connection.accessTokenExpiresAt, now)) return ok(connection, now);

    return this.refresh(tx, connection, userId, service, now);
  }

  /**
   * A connector says the provider refused this user's token (`credential.rejected.v1`). The
   * token may just have expired early, so the connection is refreshed now: a grant the provider
   * honours stays connected, a gone one becomes `revoked`, and a provider outage changes nothing.
   * Returns the connection's outcome; never hands the token out.
   */
  async reject(
    userId: string,
    service: string,
    now = new Date(),
  ): Promise<'connected' | 'revoked' | 'unchanged'> {
    try {
      return await this.db.transaction(async (tx) => {
        const connection = await this.connections.findForUpdate(tx, userId, service);
        if (!connection || connection.status === 'revoked') return 'unchanged';
        const reply = await this.refresh(tx, connection, userId, service, now);
        if (reply.status === 'ok') return 'connected';
        return reply.code === 'revoked' ? 'revoked' : 'unchanged';
      });
    } catch (error) {
      if (!(error instanceof TokenDecryptionError)) throw error;
      this.logger.error(`${service}: stored tokens cannot be decrypted (${error.message})`);
      return 'unchanged';
    }
  }

  /** Refreshes `connection`, locked by `tx`, and stores the new tokens or the revocation. */
  private async refresh(
    tx: DbTransaction,
    connection: Connection,
    userId: string,
    service: string,
    now: Date,
  ): Promise<TokenReply> {
    const refreshDead =
      connection.refreshTokenExpiresAt !== null && connection.refreshTokenExpiresAt <= now;
    if (!connection.refreshToken || refreshDead) {
      await this.connections.markRevoked(userId, service, tx);
      this.logger.warn(`${service}: access token unusable and cannot be refreshed, revoked`);
      return failed('revoked');
    }

    const provider = await this.provider(service);
    if (!provider) return failed('refresh_failed');
    try {
      const tokens = await provider.refresh(connection.refreshToken);
      // Providers that keep the refresh token send none back: keep ours.
      const next: Connection = {
        ...connection,
        ...tokens,
        refreshToken: tokens.refreshToken ?? connection.refreshToken,
        refreshTokenExpiresAt: tokens.refreshToken
          ? tokens.refreshTokenExpiresAt
          : connection.refreshTokenExpiresAt,
        scopes: tokens.scopes.length > 0 ? tokens.scopes : connection.scopes,
      };
      await this.connections.save(userId, service, next, tx);
      return ok(next, now);
    } catch (error) {
      if (!(error instanceof OAuthFlowError)) throw error;
      if (error.code !== undefined && GRANT_GONE.has(error.code)) {
        await this.connections.markRevoked(userId, service, tx);
        this.logger.warn(`${service}: refresh refused (${error.code}), revoked`);
        return failed('revoked');
      }
      this.logger.warn(`${service}: ${error.message}`);
      return failed('refresh_failed');
    }
  }

  private async provider(service: string): Promise<OAuthProvider | undefined> {
    const auth = (await this.catalog.service(service))?.manifest.auth as ManifestAuth | undefined;
    const provider = auth?.type === 'oauth2' ? this.providers.resolve(service, auth) : undefined;
    if (provider instanceof OAuthProvider) return provider;
    this.logger.warn(`${service}: cannot refresh, ${provider?.problem ?? 'no OAuth2 manifest'}`);
    return undefined;
  }
}

function expiresSoon(expiresAt: Date | null, now: Date): boolean {
  return expiresAt !== null && expiresAt.getTime() - now.getTime() < REFRESH_MARGIN_MS;
}

function ok(connection: Pick<Connection, 'accessToken' | 'accessTokenExpiresAt'>, now: Date) {
  const expiresAt =
    connection.accessTokenExpiresAt ?? new Date(now.getTime() + NO_EXPIRY_LIFETIME_MS);
  return {
    status: 'ok',
    accessToken: connection.accessToken,
    expiresAt: expiresAt.toISOString(),
  } satisfies TokenReply;
}
