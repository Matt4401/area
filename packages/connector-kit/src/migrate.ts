import { runMigrations, type RunMigrationsOptions } from '@area/db';
import type { ConnectorDb } from './bootstrap.ts';

export interface MigrateConnectorOptions extends RunMigrationsOptions {
  /** The connector's database, as passed to `bootstrapConnector`. */
  readonly db: ConnectorDb;
  /** Absolute path of the folder written by `drizzle-kit generate`. */
  readonly migrationsFolder: string;
}

/**
 * The whole `migrate.ts` of a connector, run by its `*-migrate` Compose service
 * before the app starts. Applies the committed migrations with the owner role
 * (`<PREFIX>_MIGRATION_DATABASE_URL`, never in the app's environment).
 * Rejects on the first failure, so the process exits non-zero.
 */
export async function migrateConnector({
  db,
  migrationsFolder,
  ...options
}: MigrateConnectorOptions): Promise<void> {
  await runMigrations([{ name: db.name, envPrefix: db.envPrefix, migrationsFolder }], options);
}
