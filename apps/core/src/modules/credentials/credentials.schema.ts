import { sql } from 'drizzle-orm';
import {
  bytea,
  check,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

// Tables of the credentials module; no other module imports this file (ADR-0006).

export const CONNECTION_STATUSES = ['connected', 'revoked'] as const;

/** A user's delegated access to one service (ADR-0023). Tokens are AES-256-GCM sealed values. */
export const connections = pgTable(
  'connections',
  {
    /** identity's user id; no foreign key across databases (ADR-0006). */
    userId: uuid('user_id').notNull(),
    /** Service id, the connector's `manifest.name`. */
    service: text().notNull(),
    /** `revoked`: the provider refused a refresh, the user must reconnect. */
    status: text({ enum: CONNECTION_STATUSES }).notNull().default('connected'),
    accessToken: bytea('access_token').notNull(),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    refreshToken: bytea('refresh_token'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    scopes: text().array().notNull().default([]),
    /** Key that sealed both tokens; older versions are re-encrypted at the next write. */
    keyVersion: integer('key_version').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.service] }),
    check('connections_status', sql`${table.status} in ('connected', 'revoked')`),
  ],
);

/**
 * An authorization the user started and the provider has not called back for yet (ADR-0023).
 * Single use: the callback deletes it, and only a callback that finds it is accepted.
 */
export const pendingAuthorizations = pgTable('pending_authorizations', {
  /** Random `state` sent to the provider, returned in the callback. */
  state: text().primaryKey(),
  userId: uuid('user_id').notNull(),
  service: text().notNull(),
  /** PKCE verifier; only its S256 challenge leaves core. */
  codeVerifier: text('code_verifier').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});
