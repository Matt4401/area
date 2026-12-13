// Test helper: a real PostgreSQL (Testcontainers), prepared like Docker Compose.
// Import it only from `*.db.test.ts` files, as `@area/db/testing`: it is the one
// place that knows the image and the bootstrap folder, so tests carry no path.
// Production code never imports it, and @testcontainers/postgresql stays a
// dev dependency of the packages that run database tests.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';

// The only paths: this file never moves relative to the repository root.
const ROOT = new URL('../../../', import.meta.url);
const BOOTSTRAP_DIR = fileURLToPath(new URL('infra/postgres', ROOT));

// The postgres service lives in compose.base.yaml, shared by every Compose entry point.
const COMPOSE_FILE = 'compose.base.yaml';

/** The PostgreSQL image of Compose, so tests and Compose never disagree. */
export const POSTGRES_IMAGE = (() => {
  const compose = readFileSync(new URL(COMPOSE_FILE, ROOT), 'utf8');
  const image = /^\s*image:\s*(postgres:\S+)\s*$/m.exec(compose)?.[1];
  if (!image) throw new Error(`${COMPOSE_FILE} declares no postgres:<tag> image`);
  return image;
})();

export type Role = 'owner' | 'runtime';

export interface TestPostgres {
  readonly container: StartedPostgreSqlContainer;
  /** URL of a database's role, e.g. `url('identity', 'runtime')`. */
  url(database: string, role: Role): string;
  /** URL of the superuser on its default database. */
  readonly superuserUrl: string;
  /** The password bootstrap.sh gave a role. */
  password(database: string, role: Role): string;
  /**
   * Runs infra/postgres/bootstrap.sh for `databases` (default: those given to
   * `startPostgres`). Resolves with its exit code and output; never throws.
   */
  bootstrap(databases?: readonly string[]): Promise<{ exitCode: number; output: string }>;
  /** `<PREFIX>_DATABASE_URL` and `<PREFIX>_MIGRATION_DATABASE_URL` of each database. */
  env(databases?: readonly string[]): Record<string, string>;
  stop(): Promise<void>;
}

const prefixOf = (database: string) => database.toUpperCase();

/**
 * Starts PostgreSQL and, when `databases` is not empty, creates each one with
 * its `<db>_owner` and `<db>_runtime` roles through the same bootstrap.sh as
 * Compose. Fails if the bootstrap fails.
 *
 * ```ts
 * const pg = await startPostgres(['identity']);
 * for (const [key, value] of Object.entries(pg.env())) vi.stubEnv(key, value);
 * ```
 */
export async function startPostgres(databases: readonly string[] = []): Promise<TestPostgres> {
  const container = await new PostgreSqlContainer(POSTGRES_IMAGE)
    .withCopyDirectoriesToContainer([{ source: BOOTSTRAP_DIR, target: '/bootstrap' }])
    .start();
  const base = `${container.getHost()}:${container.getPort()}`;

  const password = (database: string, role: Role) => `${database}-${role}-pw`;
  const url = (database: string, role: Role) =>
    `postgres://${database}_${role}:${password(database, role)}@${base}/${database}`;

  const pg: TestPostgres = {
    container,
    url,
    password,
    superuserUrl: container.getConnectionUri(),
    async bootstrap(names = databases) {
      const passwords = Object.fromEntries(
        names.flatMap((db) => [
          [`${prefixOf(db)}_DB_OWNER_PASSWORD`, password(db, 'owner')],
          [`${prefixOf(db)}_DB_RUNTIME_PASSWORD`, password(db, 'runtime')],
        ]),
      );
      const { exitCode, output } = await container.exec(['sh', '/bootstrap/bootstrap.sh'], {
        env: { AREA_DATABASES: names.join(' '), PGUSER: container.getUsername(), ...passwords },
      });
      return { exitCode, output };
    },
    env(names = databases) {
      return Object.fromEntries(
        names.flatMap((db) => [
          [`${prefixOf(db)}_DATABASE_URL`, url(db, 'runtime')],
          [`${prefixOf(db)}_MIGRATION_DATABASE_URL`, url(db, 'owner')],
        ]),
      );
    },
    stop: async () => {
      await container.stop();
    },
  };

  if (databases.length > 0) {
    const result = await pg.bootstrap();
    if (result.exitCode !== 0) {
      await container.stop();
      throw new Error(`bootstrap.sh failed (exit ${result.exitCode}):\n${result.output}`);
    }
  }
  return pg;
}
