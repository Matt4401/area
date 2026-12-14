import { Injectable } from '@nestjs/common';
import { type Db, type DbTransaction, InjectDb } from '@area/db';
import { and, eq } from 'drizzle-orm';
import { CONNECTION_STATUSES, connections } from './credentials.schema.ts';
import { TokenCipher } from './token-cipher.ts';

/** Tokens of a grant, as the provider returned them. */
export interface Tokens {
  readonly accessToken: string;
  readonly accessTokenExpiresAt: Date | null;
  readonly refreshToken: string | null;
  readonly refreshTokenExpiresAt: Date | null;
  readonly scopes: readonly string[];
}

export interface Connection extends Tokens {
  readonly userId: string;
  readonly service: string;
  readonly status: (typeof CONNECTION_STATUSES)[number];
}

/** Authenticated with each sealed token: binds it to its row and its field. */
const context = (userId: string, service: string, field: 'access' | 'refresh') =>
  `${userId}:${service}:${field}`;

/**
 * The only code that sees tokens in clear (ADR-0023): it encrypts on write and decrypts on read.
 * Never log what it returns.
 */
@Injectable()
export class ConnectionsRepository {
  constructor(
    @InjectDb('credentials') private readonly db: Db,
    private readonly cipher: TokenCipher,
  ) {}

  /**
   * Stores a new grant or a refresh, sealed under the current key, and marks the connection
   * `connected`. Rewriting a row is also how it moves to a new key.
   */
  async save(
    userId: string,
    service: string,
    tokens: Tokens,
    tx: Db | DbTransaction = this.db,
  ): Promise<void> {
    const row = {
      status: 'connected' as const,
      accessToken: this.cipher.encrypt(tokens.accessToken, context(userId, service, 'access')),
      accessTokenExpiresAt: tokens.accessTokenExpiresAt,
      refreshToken:
        tokens.refreshToken === null
          ? null
          : this.cipher.encrypt(tokens.refreshToken, context(userId, service, 'refresh')),
      refreshTokenExpiresAt: tokens.refreshTokenExpiresAt,
      scopes: [...tokens.scopes],
      keyVersion: this.cipher.currentKeyVersion,
      updatedAt: new Date(),
    };
    await tx
      .insert(connections)
      .values({ userId, service, ...row })
      .onConflictDoUpdate({ target: [connections.userId, connections.service], set: row });
  }

  /** The connection with its tokens decrypted; throws `TokenDecryptionError` if one was altered. */
  async find(
    userId: string,
    service: string,
    tx: Db | DbTransaction = this.db,
  ): Promise<Connection | undefined> {
    const [row] = await tx.select().from(connections).where(this.key(userId, service));
    if (!row) return undefined;
    return {
      userId,
      service,
      status: row.status,
      accessToken: this.cipher.decrypt(
        row.accessToken,
        row.keyVersion,
        context(userId, service, 'access'),
      ),
      accessTokenExpiresAt: row.accessTokenExpiresAt,
      refreshToken:
        row.refreshToken === null
          ? null
          : this.cipher.decrypt(
              row.refreshToken,
              row.keyVersion,
              context(userId, service, 'refresh'),
            ),
      refreshTokenExpiresAt: row.refreshTokenExpiresAt,
      scopes: row.scopes,
    };
  }

  /** Status of each service the user has a connection with; decrypts nothing. */
  async statuses(userId: string): Promise<Map<string, Connection['status']>> {
    const rows = await this.db
      .select({ service: connections.service, status: connections.status })
      .from(connections)
      .where(eq(connections.userId, userId));
    return new Map(rows.map((row) => [row.service, row.status]));
  }

  /** Deletes the tokens; returns whether there were any. */
  async delete(userId: string, service: string): Promise<boolean> {
    const deleted = await this.db
      .delete(connections)
      .where(this.key(userId, service))
      .returning({ service: connections.service });
    return deleted.length > 0;
  }

  private key(userId: string, service: string) {
    return and(eq(connections.userId, userId), eq(connections.service, service));
  }
}
