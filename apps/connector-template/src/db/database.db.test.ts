// `pnpm test:db` (needs Docker): this connector's committed migrations apply to a real
// PostgreSQL prepared by the same bootstrap as Docker Compose, and the app's runtime role
// reaches its database. Inherited by every connector created from the template.
import { fileURLToPath } from 'node:url';
import { migrateConnector } from '@area/connector-kit';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { db } from './db.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as the root compose.yaml
// bootstrap.sh and its sql/ files, mounted at /bootstrap as in Compose.
const bootstrapDir = fileURLToPath(new URL('../../../../infra/postgres', import.meta.url));
const migrationsFolder = fileURLToPath(new URL('./migrations', import.meta.url));
const passwords = { owner: 'test-owner', runtime: 'test-runtime' };

let pg: StartedPostgreSqlContainer;
const url = (role: 'owner' | 'runtime') =>
  `postgres://${db.name}_${role}:${passwords[role]}@${pg.getHost()}:${pg.getPort()}/${db.name}`;

beforeAll(async () => {
  pg = await new PostgreSqlContainer(IMAGE)
    .withCopyDirectoriesToContainer([{ source: bootstrapDir, target: '/bootstrap' }])
    .start();
  const result = await pg.exec(['sh', '/bootstrap/bootstrap.sh'], {
    env: {
      AREA_DATABASES: db.name,
      PGUSER: pg.getUsername(),
      [`${db.envPrefix}_DB_OWNER_PASSWORD`]: passwords.owner,
      [`${db.envPrefix}_DB_RUNTIME_PASSWORD`]: passwords.runtime,
    },
  });
  expect(result.exitCode, result.output).toBe(0);
});

afterAll(async () => {
  await pg?.stop();
});

test('the committed migrations apply with the owner role, and the runtime role connects', async () => {
  await migrateConnector({
    db,
    migrationsFolder,
    env: { [`${db.envPrefix}_MIGRATION_DATABASE_URL`]: url('owner') },
    log: () => {},
  });

  const runtime = drizzle({ connection: { connectionString: url('runtime'), max: 1 } });
  try {
    const { rows } = await runtime.execute<{ db: string; role: string }>(
      sql`select current_database() as db, current_user as role`,
    );
    expect(rows[0]).toEqual({ db: db.name, role: `${db.name}_runtime` });
  } finally {
    await runtime.$client.end();
  }
});
