import { Injectable } from '@nestjs/common';
import { type Db, type DbTransaction, InjectDb } from '@area/db';
import { and, count, eq, lt } from 'drizzle-orm';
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
      ...this.seal(userId, service, tokens.accessToken, tokens.refreshToken),
      accessTokenExpiresAt: tokens.accessTokenExpiresAt,
      refreshTokenExpiresAt: tokens.refreshTokenExpiresAt,
      scopes: [...tokens.scopes],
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
    return row && this.open(row);
  }

  /**
   * Like `find`, and locks the row until `tx` ends: a second refresh of the same connection
   * waits, then reads the tokens the first one stored (GitHub rotates refresh tokens).
   */
  async findForUpdate(
    tx: DbTransaction,
    userId: string,
    service: string,
  ): Promise<Connection | undefined> {
    const [row] = await tx
      .select()
      .from(connections)
      .where(this.key(userId, service))
      .for('update');
    return row && this.open(row);
  }

  /** The provider refused a refresh: the user must reconnect. Tokens stay until they disconnect. */
  async markRevoked(userId: string, service: string, tx: Db | DbTransaction = this.db) {
    await tx
      .update(connections)
      .set({ status: 'revoked', updatedAt: new Date() })
      .where(this.key(userId, service));
  }

  /**
   * Re-encrypts up to `limit` rows still sealed under an older key, and returns how many.
   * Rows another instance is working on are skipped (SKIP LOCKED), so instances share the work.
   */
  async reencryptStale(limit = 100): Promise<number> {
    return this.db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(connections)
        .where(lt(connections.keyVersion, this.cipher.currentKeyVersion))
        .limit(limit)
        .for('update', { skipLocked: true });
      for (const row of rows) {
        const { userId, service, accessToken, refreshToken } = this.open(row);
        await tx
          .update(connections)
          .set({ ...this.seal(userId, service, accessToken, refreshToken) })
          .where(this.key(userId, service));
      }
      return rows.length;
    });
  }

  /** Rows still sealed under an older key: the old key can go once this is 0. */
  async countStale(): Promise<number> {
    const [row] = await this.db
      .select({ n: count() })
      .from(connections)
      .where(lt(connections.keyVersion, this.cipher.currentKeyVersion));
    return row?.n ?? 0;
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

  /** Both tokens sealed under the current key, with its version. */
  private seal(userId: string, service: string, accessToken: string, refreshToken: string | null) {
    return {
      accessToken: this.cipher.encrypt(accessToken, context(userId, service, 'access')),
      refreshToken:
        refreshToken === null
          ? null
          : this.cipher.encrypt(refreshToken, context(userId, service, 'refresh')),
      keyVersion: this.cipher.currentKeyVersion,
    };
  }

  private open(row: typeof connections.$inferSelect): Connection {
    const { userId, service, keyVersion } = row;
    return {
      userId,
      service,
      status: row.status,
      accessToken: this.cipher.decrypt(
        row.accessToken,
        keyVersion,
        context(userId, service, 'access'),
      ),
      accessTokenExpiresAt: row.accessTokenExpiresAt,
      refreshToken:
        row.refreshToken === null
          ? null
          : this.cipher.decrypt(row.refreshToken, keyVersion, context(userId, service, 'refresh')),
      refreshTokenExpiresAt: row.refreshTokenExpiresAt,
      scopes: row.scopes,
    };
  }

  private key(userId: string, service: string) {
    return and(eq(connections.userId, userId), eq(connections.service, service));
  }
}
