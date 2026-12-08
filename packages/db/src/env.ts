import { readFileSync } from 'node:fs';

import { parse } from 'smol-toml';
import { z } from 'zod';

/**
 * Prefix of a database's variables, e.g. `IDENTITY` for
 * `IDENTITY_DATABASE_URL`. Upper case, digits and underscores.
 */
export type DbEnvPrefix = Uppercase<string>;

const poolMax = z.number().int().min(1).max(100);
/** Milliseconds, at least 1: 0 would mean "wait forever" to node-postgres. */
const millisValue = z.number().int().min(1).max(3_600_000);

const defaultsSchema = z.strictObject({
  pool: z.strictObject({
    max: poolMax,
    connect_timeout_ms: millisValue,
    idle_timeout_ms: millisValue,
    statement_timeout_ms: millisValue,
  }),
});

/**
 * Pool defaults, read once from `defaults.toml` at the package root. The path
 * is the same from `src/` and `dist/`, so tests and builds read the same file.
 */
const defaults = defaultsSchema.parse(
  parse(readFileSync(new URL('../defaults.toml', import.meta.url), 'utf8')),
).pool;

/** Default pool size per replica (ADR-0004: services × replicas × pool < max_connections). */
export const DEFAULT_POOL_MAX = defaults.max;
/** Default wait for a connection (new, or free in a full pool) before the query fails. */
export const DEFAULT_CONNECT_TIMEOUT_MS = defaults.connect_timeout_ms;
/** Default time an unused connection stays open in the pool. */
export const DEFAULT_IDLE_TIMEOUT_MS = defaults.idle_timeout_ms;
/** Default server-side limit on one statement; PostgreSQL cancels it past this. */
export const DEFAULT_STATEMENT_TIMEOUT_MS = defaults.statement_timeout_ms;

const PREFIX = /^[A-Z][A-Z0-9_]*$/;

export const urlKey = <P extends DbEnvPrefix>(prefix: P) => `${prefix}_DATABASE_URL` as const;
export const poolMaxKey = <P extends DbEnvPrefix>(prefix: P) => `${prefix}_DB_POOL_MAX` as const;
export const connectTimeoutKey = <P extends DbEnvPrefix>(prefix: P) =>
  `${prefix}_DB_CONNECT_TIMEOUT_MS` as const;
export const idleTimeoutKey = <P extends DbEnvPrefix>(prefix: P) =>
  `${prefix}_DB_IDLE_TIMEOUT_MS` as const;
export const statementTimeoutKey = <P extends DbEnvPrefix>(prefix: P) =>
  `${prefix}_DB_STATEMENT_TIMEOUT_MS` as const;
export const migrationUrlKey = <P extends DbEnvPrefix>(prefix: P) =>
  `${prefix}_MIGRATION_DATABASE_URL` as const;

const postgresUrl = () => z.url({ protocol: /^postgres(ql)?$/ });
const millis = (fallback: number) =>
  z.coerce.number().int().min(1).max(3_600_000).default(fallback);

type WithDefault = z.ZodDefault<z.ZodCoercedNumber>;

function assertPrefix(prefix: string): void {
  if (!PREFIX.test(prefix)) {
    throw new Error(`Invalid database env prefix "${prefix}": use upper case, digits and _`);
  }
}

/**
 * Variables a service needs to reach one database at runtime, to spread into
 * its config schema (`packages/config`):
 *
 * ```ts
 * const coreEnv = z.object({ ...dbEnv('IDENTITY'), ...dbEnv('WORKFLOW') });
 * ```
 *
 * Defaults live in `defaults.toml` at the package root.
 *
 * | Variable                             | Default |
 * | ------------------------------------ | ------- |
 * | `<PREFIX>_DATABASE_URL`              | required, `postgres://` URL of the **runtime** role |
 * | `<PREFIX>_DB_POOL_MAX`               | {@link DEFAULT_POOL_MAX} connections per replica |
 * | `<PREFIX>_DB_CONNECT_TIMEOUT_MS`     | {@link DEFAULT_CONNECT_TIMEOUT_MS} |
 * | `<PREFIX>_DB_IDLE_TIMEOUT_MS`        | {@link DEFAULT_IDLE_TIMEOUT_MS} |
 * | `<PREFIX>_DB_STATEMENT_TIMEOUT_MS`   | {@link DEFAULT_STATEMENT_TIMEOUT_MS} |
 */
export function dbEnv<P extends DbEnvPrefix>(prefix: P) {
  assertPrefix(prefix);
  return {
    [urlKey(prefix)]: postgresUrl(),
    [poolMaxKey(prefix)]: z.coerce.number().int().min(1).max(100).default(DEFAULT_POOL_MAX),
    [connectTimeoutKey(prefix)]: millis(DEFAULT_CONNECT_TIMEOUT_MS),
    [idleTimeoutKey(prefix)]: millis(DEFAULT_IDLE_TIMEOUT_MS),
    [statementTimeoutKey(prefix)]: millis(DEFAULT_STATEMENT_TIMEOUT_MS),
  } as { [K in ReturnType<typeof urlKey<P>>]: z.ZodURL } & {
    [
      K in
        | ReturnType<typeof poolMaxKey<P>>
        | ReturnType<typeof connectTimeoutKey<P>>
        | ReturnType<typeof idleTimeoutKey<P>>
        | ReturnType<typeof statementTimeoutKey<P>>
    ]: WithDefault;
  };
}

/**
 * Variable the migrate job needs for one database: `<PREFIX>_MIGRATION_DATABASE_URL`,
 * the URL of the **owner** role (DDL rights). Never part of the app's schema.
 */
export function migrationEnv<P extends DbEnvPrefix>(prefix: P) {
  assertPrefix(prefix);
  return { [migrationUrlKey(prefix)]: postgresUrl() } as {
    [K in ReturnType<typeof migrationUrlKey<P>>]: z.ZodURL;
  };
}
