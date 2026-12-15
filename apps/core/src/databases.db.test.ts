// `pnpm test:db` (needs Docker). Against a real PostgreSQL prepared like Docker Compose
// (@area/db/testing): each stateful module must reach its own database with its own role.
import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getDbToken, runMigrations, type Db } from '@area/db';
import { healthCheckResponse } from '@area/contracts';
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

    // SYS-HEALTH: every database is up (the broker is not: still 503)...
    const health = async () => {
      const start = performance.now();
      const res = await app.inject({ url: '/api/health' });
      return { ms: performance.now() - start, body: healthCheckResponse.parse(res.json()) };
    };
    const up = await health();
    for (const name of databases) {
      expect(up.body.details[`postgres.${name}`]?.status, name).toBe('up');
    }
    // ...and down, still in under 1 s, while PostgreSQL hangs: a paused container accepts no
    // connection and never refuses one, so only the indicator's timeout ends the wait.
    execFileSync('docker', ['pause', pg.container.getId()]);
    try {
      const down = await health();
      expect(down.ms).toBeLessThan(1000);
      for (const name of databases) {
        expect(down.body.error?.[`postgres.${name}`]?.status, name).toBe('down');
      }
    } finally {
      execFileSync('docker', ['unpause', pg.container.getId()]);
    }
  } finally {
    await app.close();
  }
});
