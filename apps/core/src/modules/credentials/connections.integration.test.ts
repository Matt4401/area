// The token store (#187, ADR-0023) against a real PostgreSQL with the credentials migrations:
// what the database holds, and what happens when someone with write access tampers with it.
import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { type Db, runMigrations } from '@area/db';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { ConnectionsRepository, type Tokens } from './connections.repository.ts';
import { type Keyring, TokenCipher, TokenDecryptionError } from './token-cipher.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml

let pg: StartedPostgreSqlContainer;
let db: Db & { $client: { end(): Promise<void> } };

const KEY_1 = randomBytes(32);
const KEY_2 = randomBytes(32);
const keyring = (...versions: (1 | 2)[]): Keyring => ({
  current: Math.max(...versions),
  keys: new Map(versions.map((v) => [v, v === 1 ? KEY_1 : KEY_2])),
});
const repository = (ring: Keyring) => new ConnectionsRepository(db, new TokenCipher(ring));

const tokens = (): Tokens => ({
  accessToken: `ghu_${randomBytes(18).toString('hex')}`,
  accessTokenExpiresAt: new Date(Date.now() + 8 * 3600_000),
  refreshToken: `ghr_${randomBytes(30).toString('hex')}`,
  refreshTokenExpiresAt: new Date(Date.now() + 184 * 86400_000),
  scopes: ['repo'],
});

/** The whole row as the database renders it, bytea in hex. */
const rawRow = async (userId: string) =>
  (
    await db.execute<{ row: string }>(
      sql`select row_to_json(c)::text as row from connections c where user_id = ${userId}`,
    )
  ).rows[0]!.row;

beforeAll(async () => {
  pg = await new PostgreSqlContainer(IMAGE).start();
  await runMigrations(
    [
      {
        name: 'credentials',
        envPrefix: 'CREDENTIALS',
        migrationsFolder: fileURLToPath(new URL('./db/migrations', import.meta.url)),
      },
    ],
    { env: { CREDENTIALS_MIGRATION_DATABASE_URL: pg.getConnectionUri() }, log: () => {} },
  );
  db = drizzle({ connection: pg.getConnectionUri() }) as typeof db;
});

afterAll(async () => {
  await db?.$client.end();
  await pg?.stop();
});

beforeEach(() => db.execute(sql`truncate connections`));

test('a stored token reads back unchanged, and the raw row holds no part of it', async () => {
  const store = repository(keyring(1));
  const alice = randomUUID();
  const granted = tokens();
  await store.save(alice, 'github', granted);

  expect(await store.find(alice, 'github')).toEqual({
    userId: alice,
    service: 'github',
    status: 'connected',
    ...granted,
  });
  const row = await rawRow(alice);
  for (const token of [granted.accessToken, granted.refreshToken!]) {
    // Any 12-character slice, as text, hex or base64.
    const slice = token.slice(4, 16);
    expect(row).not.toContain(slice);
    expect(row).not.toContain(Buffer.from(slice).toString('hex'));
    expect(row).not.toContain(Buffer.from(token).toString('base64').slice(4, 16));
  }
  expect(row).toContain('"key_version":1');
});

test('a grant without a refresh token is stored as is', async () => {
  const store = repository(keyring(1));
  const bob = randomUUID();
  const granted = { ...tokens(), refreshToken: null, refreshTokenExpiresAt: null };
  await store.save(bob, 'github', granted);
  expect(await store.find(bob, 'github')).toMatchObject(granted);
});

test('one altered byte in the database fails to decrypt', async () => {
  const store = repository(keyring(1));
  const alice = randomUUID();
  await store.save(alice, 'github', tokens());
  await db.execute(
    sql`update connections set access_token = set_byte(access_token, 20, get_byte(access_token, 20) # 1)
        where user_id = ${alice}`,
  );
  await expect(store.find(alice, 'github')).rejects.toBeInstanceOf(TokenDecryptionError);
});

test('a token copied to another row or field fails to decrypt', async () => {
  const store = repository(keyring(1));
  const [alice, mallory] = [randomUUID(), randomUUID()];
  await store.save(alice, 'github', tokens());
  await store.save(mallory, 'github', tokens());

  // Mallory's row gets Alice's ciphertext: same key, other user.
  await db.execute(
    sql`update connections set access_token = (select access_token from connections where user_id = ${alice})
        where user_id = ${mallory}`,
  );
  await expect(store.find(mallory, 'github')).rejects.toBeInstanceOf(TokenDecryptionError);

  // Alice's access and refresh tokens swapped.
  await db.execute(
    sql`update connections set access_token = refresh_token, refresh_token = access_token
        where user_id = ${alice}`,
  );
  await expect(store.find(alice, 'github')).rejects.toBeInstanceOf(TokenDecryptionError);
});

test('after a rotation, old rows still read and move to the new key at their next write', async () => {
  const alice = randomUUID();
  const granted = tokens();
  await repository(keyring(1)).save(alice, 'github', granted);

  const rotated = repository(keyring(1, 2));
  expect(await rotated.find(alice, 'github')).toMatchObject(granted);
  const refreshed = tokens();
  await rotated.save(alice, 'github', refreshed);
  expect(await rawRow(alice)).toContain('"key_version":2');

  // The old key can go once no row uses it.
  expect(await repository(keyring(2)).find(alice, 'github')).toMatchObject(refreshed);
});

test('delete removes the tokens', async () => {
  const store = repository(keyring(1));
  const alice = randomUUID();
  await store.save(alice, 'github', tokens());
  expect(await store.delete(alice, 'github')).toBe(true);
  expect(await store.find(alice, 'github')).toBeUndefined();
  expect(await store.delete(alice, 'github')).toBe(false);
  const left = await db.execute<{ n: number }>(sql`select count(*)::int as n from connections`);
  expect(left.rows[0]!.n).toBe(0);
});
