// `pnpm test:db` (needs Docker): this connector's committed migrations apply to a real
// PostgreSQL prepared like Docker Compose (@area/db/testing), and the app's runtime role
// reaches its database. Inherited by every connector created from the template.
import { fileURLToPath } from 'node:url';
import { migrateConnector } from '@area/connector-kit';
import { startPostgres, type TestPostgres } from '@area/db/testing';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { db } from './db.ts';

const migrationsFolder = fileURLToPath(new URL('./migrations', import.meta.url));

let pg: TestPostgres;

beforeAll(async () => {
  pg = await startPostgres([db.name]);
}, 120_000);

afterAll(async () => {
  await pg?.stop();
});

test('the committed migrations apply with the owner role, and the runtime role connects', async () => {
  await migrateConnector({ db, migrationsFolder, env: pg.env(), log: () => {} });

  const runtime = drizzle({ connection: { connectionString: pg.url(db.name, 'runtime'), max: 1 } });
  try {
    const { rows } = await runtime.execute<{ db: string; role: string }>(
      sql`select current_database() as db, current_user as role`,
    );
    expect(rows[0]).toEqual({ db: db.name, role: `${db.name}_runtime` });
  } finally {
    await runtime.$client.end();
  }
});
