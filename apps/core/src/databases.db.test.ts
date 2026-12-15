// `pnpm test:db` (needs Docker). Against a real PostgreSQL prepared like Docker Compose
// (@area/db/testing): each stateful module must reach its own database with its own role.
import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { getDbToken, runMigrations, type Db } from '@area/db';
import { startPostgres, type TestPostgres } from '@area/db/testing';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createApp } from './create-app.ts';

const databases = ['identity', 'credentials', 'workflow', 'catalog', 'scheduler', 'engine'];

let pg: TestPostgres;

beforeAll(async () => {
  pg = await startPostgres(databases);
  for (const [key, value] of Object.entries(pg.env())) vi.stubEnv(key, value);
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
