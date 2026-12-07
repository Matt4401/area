import { z } from 'zod';

/**
 * Prefix of a database's variables, e.g. `IDENTITY` for
 * `IDENTITY_DATABASE_URL`. Upper case, digits and underscores.
 */
export type DbEnvPrefix = Uppercase<string>;

/** Default pool size per replica (ADR-0004: services × replicas × pool < max_connections). */
export const DEFAULT_POOL_MAX = 5;

const PREFIX = /^[A-Z][A-Z0-9_]*$/;

export const urlKey = <P extends DbEnvPrefix>(prefix: P) => `${prefix}_DATABASE_URL` as const;
export const poolMaxKey = <P extends DbEnvPrefix>(prefix: P) => `${prefix}_DB_POOL_MAX` as const;
export const migrationUrlKey = <P extends DbEnvPrefix>(prefix: P) =>
  `${prefix}_MIGRATION_DATABASE_URL` as const;

const postgresUrl = () => z.url({ protocol: /^postgres(ql)?$/ });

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
 * - `<PREFIX>_DATABASE_URL`: `postgres://` URL of the **runtime** role.
 * - `<PREFIX>_DB_POOL_MAX`: pool size per replica, default {@link DEFAULT_POOL_MAX}.
 */
export function dbEnv<P extends DbEnvPrefix>(prefix: P) {
  assertPrefix(prefix);
  return {
    [urlKey(prefix)]: postgresUrl(),
    [poolMaxKey(prefix)]: z.coerce.number().int().min(1).max(100).default(DEFAULT_POOL_MAX),
  } as { [K in ReturnType<typeof urlKey<P>>]: z.ZodURL } & {
    [K in ReturnType<typeof poolMaxKey<P>>]: z.ZodDefault<z.ZodCoercedNumber>;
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
