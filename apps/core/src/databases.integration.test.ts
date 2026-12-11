// Against a real PostgreSQL (Testcontainers), prepared by the same bootstrap script as
// Docker Compose: each stateful module must reach its own database with its own role.
import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { getDbToken, runMigrations, type Db } from '@area/db';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createApp } from './create-app.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
const bootstrapScript = fileURLToPath(
  new URL('../../../infra/postgres/bootstrap.sh', import.meta.url),
);
const sqlDir = fileURLToPath(new URL('../../../infra/postgres/sql', import.meta.url));
const databases = ['identity', 'credentials', 'workflow', 'catalog', 'engine'];

let pg: StartedPostgreSqlContainer;
const url = (role: string, database: string) =>
  `postgres://${role}:pw-${database}@${pg.getHost()}:${pg.getPort()}/${database}`;

beforeAll(async () => {
  pg = await new PostgreSqlContainer(IMAGE)
    .withCopyFilesToContainer([{ source: bootstrapScript, target: '/bootstrap.sh' }])
    // bootstrap.sh reads its SQL files from ./sql next to itself.
    .withCopyDirectoriesToContainer([{ source: sqlDir, target: '/sql' }])
    .start();
  const passwords = Object.fromEntries(
    databases.flatMap((db) => [
      [`${db.toUpperCase()}_DB_OWNER_PASSWORD`, `pw-${db}`],
      [`${db.toUpperCase()}_DB_RUNTIME_PASSWORD`, `pw-${db}`],
    ]),
  );
  const result = await pg.exec(['sh', '/bootstrap.sh'], {
    env: { AREA_DATABASES: databases.join(' '), PGUSER: pg.getUsername(), ...passwords },
  });
  expect(result.exitCode, result.output).toBe(0);
  for (const db of databases) {
    const prefix = db.toUpperCase();
    vi.stubEnv(`${prefix}_DATABASE_URL`, url(`${db}_runtime`, db));
    vi.stubEnv(`${prefix}_MIGRATION_DATABASE_URL`, url(`${db}_owner`, db));
  }
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await pg?.stop();
});

test('each stateful module reaches its own database with its own role', async () => {
  await runMigrations(
    databases.map((name) => ({
      name,
      envPrefix: name.toUpperCase() as Uppercase<string>,
      migrationsFolder: fileURLToPath(new URL(`./modules/${name}/db/migrations`, import.meta.url)),
    })),
    { log: () => {} },
  );
  const app = await createApp();
  await app.init();
  try {
    for (const name of databases) {
      const db = app.get<Db>(getDbToken(name), { strict: false });
      const { rows } = await db.execute<{ db: string; role: string }>(
        sql`select current_database() as db, current_user as role`,
      );
      expect(rows[0], name).toEqual({ db: name, role: `${name}_runtime` });
    }
    // identity mounts Better Auth's OAuth callback on the real Fastify instance at init.
    const callback = await app.inject({ url: '/api/auth/callback/google?state=forged' });
    expect(callback.statusCode).toBe(302);
  } finally {
    await app.close();
  }
});
