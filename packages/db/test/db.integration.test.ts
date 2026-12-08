// Against a real PostgreSQL (Testcontainers, ADR-0005), prepared by the same
// bootstrap script as Docker Compose: two databases, two roles each.
import 'reflect-metadata';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createConfigModule } from '@area/config';
import { Inject, Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { type Db, DbModule, dbEnv, getDbToken, InjectDb, runMigrations } from '../src/index.ts';
import { notes } from './fixtures/notes/schema.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
// bootstrap.sh and its sql/ files, mounted at /bootstrap as in compose.yaml.
const bootstrapDir = fileURLToPath(new URL('../../../infra/postgres', import.meta.url));
const migrationsFolder = fileURLToPath(new URL('./fixtures/notes/migrations', import.meta.url));

const passwords = {
  ALPHA_DB_OWNER_PASSWORD: 'alpha-owner-pw',
  ALPHA_DB_RUNTIME_PASSWORD: 'alpha-runtime-pw',
  BETA_DB_OWNER_PASSWORD: 'beta-owner-pw',
  BETA_DB_RUNTIME_PASSWORD: 'beta-runtime-pw',
};

let pg: StartedPostgreSqlContainer;
let url: (role: string, password: string, database: string) => string;
let env: Record<string, string>;

const bootstrap = () =>
  pg.exec(['sh', '/bootstrap/bootstrap.sh'], {
    env: { AREA_DATABASES: 'alpha beta', PGUSER: pg.getUsername(), ...passwords },
  });

/** Runs `fn` with a one-connection client and closes it. */
async function withDb<T>(connectionString: string, fn: (db: Db) => Promise<T>): Promise<T> {
  const db = drizzle({ connection: { connectionString, max: 1 } });
  try {
    return await fn(db);
  } finally {
    await db.$client.end();
  }
}

/** Drizzle wraps the PostgreSQL error in `cause`: match its message. */
const pgError = (message: RegExp) =>
  expect.objectContaining({
    cause: expect.objectContaining({ message: expect.stringMatching(message) }),
  });

beforeAll(async () => {
  pg = await new PostgreSqlContainer(IMAGE)
    .withCopyDirectoriesToContainer([{ source: bootstrapDir, target: '/bootstrap' }])
    .start();
  url = (role, password, database) =>
    `postgres://${role}:${password}@${pg.getHost()}:${pg.getPort()}/${database}`;
  env = {
    ALPHA_DATABASE_URL: url('alpha_runtime', passwords.ALPHA_DB_RUNTIME_PASSWORD, 'alpha'),
    BETA_DATABASE_URL: url('beta_runtime', passwords.BETA_DB_RUNTIME_PASSWORD, 'beta'),
    ALPHA_MIGRATION_DATABASE_URL: url('alpha_owner', passwords.ALPHA_DB_OWNER_PASSWORD, 'alpha'),
    BETA_MIGRATION_DATABASE_URL: url('beta_owner', passwords.BETA_DB_OWNER_PASSWORD, 'beta'),
  };
  const first = await bootstrap();
  expect(first.exitCode, first.output).toBe(0);
}, 120_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await pg?.stop();
});

describe('bootstrap', () => {
  test('is idempotent', async () => {
    const again = await bootstrap();
    expect(again.exitCode, again.output).toBe(0);
  });

  test('a runtime role cannot open another database', async () => {
    const intruder = url('alpha_runtime', passwords.ALPHA_DB_RUNTIME_PASSWORD, 'beta');
    await expect(withDb(intruder, (db) => db.execute(sql`select 1`))).rejects.toEqual(
      pgError(/permission denied for database "beta"/),
    );
  });
});

describe('runMigrations', () => {
  const targets = [
    { name: 'alpha', envPrefix: 'ALPHA', migrationsFolder },
    { name: 'beta', envPrefix: 'BETA', migrationsFolder },
  ] as const;

  test('applies the committed migrations with the owner role, then is a no-op', async () => {
    const lines: string[] = [];
    await runMigrations(targets, { env, log: (line) => lines.push(line) });
    await runMigrations(targets, { env, log: () => {} });

    expect(lines).toContain('[migrate] beta: up to date');
    expect(lines.join('\n')).not.toMatch(/pw|postgres:\/\//);
    const owner = await withDb(env.ALPHA_MIGRATION_DATABASE_URL!, (db) =>
      db.execute<{ owner: string }>(
        sql`select tableowner as owner from pg_tables where tablename = 'notes'`,
      ),
    );
    expect(owner.rows).toEqual([{ owner: 'alpha_owner' }]);
  });

  test('as a process: exits 0 and prints no secret', () => {
    const entry = new URL('../src/index.ts', import.meta.url).href;
    const script = `
      import { runMigrations } from ${JSON.stringify(entry)};
      await runMigrations(${JSON.stringify(targets)});
    `;
    const child = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: { PATH: process.env.PATH, ...env },
      encoding: 'utf8',
    });
    expect(child.status, child.stderr).toBe(0);
    expect(child.stdout + child.stderr).not.toMatch(/pw|postgres:\/\//);
  });

  test('refuses to start when a URL is missing, before migrating anything', async () => {
    await expect(
      runMigrations(targets, {
        env: { ALPHA_MIGRATION_DATABASE_URL: env.ALPHA_MIGRATION_DATABASE_URL },
      }),
    ).rejects.toThrow('BETA_MIGRATION_DATABASE_URL: missing');
  });
});

describe('DbModule', () => {
  @Injectable()
  class Probe {
    constructor(
      @InjectDb('alpha') readonly alpha: Db,
      @Inject(getDbToken('beta')) readonly beta: Db,
    ) {}
  }

  const schema = z.object({ ...dbEnv('ALPHA'), ...dbEnv('BETA') });

  const boot = async (overrides: Record<string, string> = {}) => {
    for (const [key, value] of Object.entries({ ...env, ...overrides })) vi.stubEnv(key, value);
    @Module({
      imports: [
        await createConfigModule(schema, { ignoreEnvFile: true }),
        DbModule.forRoot({ name: 'alpha', envPrefix: 'ALPHA' }),
        DbModule.forRoot({ name: 'beta', envPrefix: 'BETA' }),
      ],
      providers: [Probe],
    })
    class AppModule {}
    return NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  };

  const whoami = (db: Db) =>
    db
      .execute<{ db: string; role: string }>(
        sql`select current_database() as db, current_user as role`,
      )
      .then((result) => result.rows[0]);

  test('two registrations reach two databases with two roles', async () => {
    const app = await boot();
    const { alpha, beta } = app.get(Probe);

    expect(await whoami(alpha)).toEqual({ db: 'alpha', role: 'alpha_runtime' });
    expect(await whoami(beta)).toEqual({ db: 'beta', role: 'beta_runtime' });

    await alpha.insert(notes).values({ body: 'only in alpha' });
    expect(await alpha.select().from(notes)).toEqual([
      expect.objectContaining({ body: 'only in alpha' }),
    ]);
    expect(await beta.select().from(notes)).toEqual([]);

    await app.close();
  });

  test('the runtime role has DML but no DDL', async () => {
    const app = await boot();
    const { alpha } = app.get(Probe);

    await expect(alpha.execute(sql`create table evil (id int)`)).rejects.toEqual(
      pgError(/permission denied for schema public/),
    );
    await expect(alpha.execute(sql`drop table notes`)).rejects.toEqual(pgError(/must be owner/));

    await app.close();
  });

  test('a transaction passed explicitly rolls back as a whole', async () => {
    const app = await boot();
    const { beta } = app.get(Probe);

    await expect(
      beta.transaction(async (tx) => {
        await tx.insert(notes).values({ body: 'rolled back' });
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');
    expect(await beta.select().from(notes)).toEqual([]);

    await app.close();
  });

  test('a full pool fails after the connect timeout instead of waiting forever', async () => {
    const app = await boot({ ALPHA_DB_POOL_MAX: '1', ALPHA_DB_CONNECT_TIMEOUT_MS: '200' });
    const { alpha } = app.get(Probe);

    // The only connection is held for 1 s by a transaction.
    const busy = alpha.transaction((tx) => tx.execute(sql`select pg_sleep(1)`));
    const started = Date.now();
    await expect(alpha.execute(sql`select 1`)).rejects.toEqual(
      pgError(/timeout exceeded when trying to connect/),
    );
    expect(Date.now() - started).toBeLessThan(900);
    await busy;

    await app.close();
  });

  test('PostgreSQL cancels a statement past the statement timeout', async () => {
    const app = await boot({ BETA_DB_STATEMENT_TIMEOUT_MS: '100' });
    const { beta } = app.get(Probe);

    await expect(beta.execute(sql`select pg_sleep(1)`)).rejects.toEqual(
      pgError(/canceling statement due to statement timeout/),
    );
    expect(await beta.select().from(notes)).toEqual([]);

    await app.close();
  });
});
