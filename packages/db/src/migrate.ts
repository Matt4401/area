import { validateEnv } from '@area/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { z } from 'zod';
import { type DbEnvPrefix, migrationEnv, migrationUrlKey } from './env.ts';

/** One database to migrate. */
export interface MigrationTarget {
  /** Name used in logs, e.g. `identity`. */
  readonly name: string;
  /** Reads `<envPrefix>_MIGRATION_DATABASE_URL` (owner role). */
  readonly envPrefix: DbEnvPrefix;
  /** Folder written by `drizzle-kit generate` (`out` in `drizzle.config.ts`). */
  readonly migrationsFolder: string;
}

export interface RunMigrationsOptions {
  /** Defaults to `process.env`. */
  readonly env?: Readonly<Record<string, unknown>>;
  /** Defaults to `console.log`. Never receives a URL or a password. */
  readonly log?: (message: string) => void;
}

/**
 * Applies the committed migrations of each target, in order, with its owner
 * role (ADR-0005). Every URL is validated before the first migration runs.
 * Already applied migrations are skipped, so running it twice is a no-op.
 * Throws on the first failure: the caller exits non-zero.
 *
 * An app's migrate entrypoint (run by its Compose `*-migrate` service):
 *
 * ```ts
 * await runMigrations([
 *   { name: 'identity', envPrefix: 'IDENTITY', migrationsFolder: 'src/modules/identity/db/migrations' },
 * ]);
 * ```
 */
export async function runMigrations(
  targets: readonly MigrationTarget[],
  { env = process.env, log = console.log }: RunMigrationsOptions = {},
): Promise<void> {
  const schema = z.object(Object.assign({}, ...targets.map((t) => migrationEnv(t.envPrefix))));
  const urls = validateEnv(schema, env) as Record<string, string>;

  for (const target of targets) {
    const db = drizzle({
      connection: {
        connectionString: urls[migrationUrlKey(target.envPrefix)],
        max: 1,
        // Fail fast if PostgreSQL is unreachable. No statement_timeout: a
        // migration may legitimately run long (index build, backfill).
        connectionTimeoutMillis: 10_000,
        application_name: `${target.name}-migrate`,
      },
    });
    try {
      log(`[migrate] ${target.name}: applying ${target.migrationsFolder}`);
      await migrate(db, { migrationsFolder: target.migrationsFolder });
      log(`[migrate] ${target.name}: up to date`);
    } finally {
      await db.$client.end();
    }
  }
}
