// The token RPC (#189, ADR-0023): the real consumer, issuer and store against PostgreSQL and a
// fake provider that rotates refresh tokens and reports errors like GitHub (HTTP 200 + `error`).
import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { ManifestAuth, Message } from '@area/contracts';
import { type Db, runMigrations } from '@area/db';
import type { MessagingClient } from '@area/messaging';
import type { RmqContext } from '@nestjs/microservices';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { CatalogReader } from '#modules/catalog/catalog.reader.ts';
import { ConnectionsRepository, type Tokens } from './connections.repository.ts';
import { CredentialsConsumer } from './credentials.consumer.ts';
import { KeyRotation } from './key-rotation.ts';
import { OAuthProviders } from './oauth-providers.ts';
import { type Keyring, TokenCipher } from './token-cipher.ts';
import { TokenIssuer } from './token-issuer.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
const CLIENT = { id: 'test-client-id', secret: 'test-only-client-secret' };
const KEY_1 = randomBytes(32);
const KEY_2 = randomBytes(32);
const V1: Keyring = { current: 1, keys: new Map([[1, KEY_1]]) };

let pg: StartedPostgreSqlContainer;
let db: Db & { $client: { end(): Promise<void> } };
let provider: Server;
let providerUrl: string;
let consumer: CredentialsConsumer;
let store: ConnectionsRepository;

// --- Fake provider ---------------------------------------------------------------------------

/** Live refresh tokens: each works once, then GitHub answers `bad_refresh_token`. */
const liveRefreshTokens = new Set<string>();
/** Every token the provider handed out, to look for them in the logs. */
const handedOut: string[] = [];
let refreshCalls = 0;
let failNext: 'server_error' | undefined;

const newTokens = () => {
  const access = `ghu_${randomBytes(18).toString('hex')}`;
  const refresh = `ghr_${randomBytes(30).toString('hex')}`;
  liveRefreshTokens.add(refresh);
  handedOut.push(access, refresh);
  return { access, refresh };
};

function startProvider(): Promise<void> {
  provider = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      const form = new URLSearchParams(body);
      const json = (status: number, payload: object) =>
        res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(payload));
      if (
        form.get('grant_type') !== 'refresh_token' ||
        form.get('client_secret') !== CLIENT.secret
      ) {
        return json(400, { error: 'invalid_request' });
      }
      refreshCalls++;
      if (failNext) {
        failNext = undefined;
        return json(502, {});
      }
      const used = form.get('refresh_token') ?? '';
      // Slow on purpose: two unserialized refreshes would both reach the provider.
      setTimeout(() => {
        if (!liveRefreshTokens.delete(used)) return json(200, { error: 'bad_refresh_token' });
        const { access, refresh } = newTokens();
        json(200, {
          access_token: access,
          token_type: 'bearer',
          expires_in: 28800,
          refresh_token: refresh,
          refresh_token_expires_in: 15897600,
          scope: '',
        });
      }, 150);
    });
  });
  return new Promise((resolve) =>
    provider.listen(0, '127.0.0.1', () => {
      providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
      resolve();
    }),
  );
}

// --- Wiring ----------------------------------------------------------------------------------

const auth = (): ManifestAuth => ({
  type: 'oauth2',
  scopes: [],
  authorizationUrl: `${providerUrl}/authorize`,
  tokenUrl: `${providerUrl}/token`,
});
const catalog = {
  service: async (name: string) => (name === 'demo' ? { manifest: { auth: auth() } } : undefined),
} as unknown as CatalogReader;
const messaging = {
  publisherOf: (message: { properties?: { userId?: unknown } }) => message.properties?.userId,
} as unknown as MessagingClient;

/** A token request; `publisher` is the broker user RabbitMQ verified (null: none). */
const request = (userId: string, publisher: string | null = 'connector-demo') =>
  consumer
    .onTokenRequest(
      {
        id: randomUUID(),
        type: 'token.request',
        version: 1,
        occurredAt: new Date().toISOString(),
        payload: { userId, service: 'demo' },
      },
      {
        getMessage: () => ({ properties: { userId: publisher, headers: {} } }),
      } as unknown as RmqContext,
    )
    .then((reply: Message<'token.reply.v1'>) => reply.payload);

/** A connector reporting that the provider refused the user's token (#307). */
const reject = (userId: string, publisher: string | null = 'connector-demo') =>
  consumer.onCredentialRejected(
    {
      id: randomUUID(),
      type: 'credential.rejected',
      version: 1,
      occurredAt: new Date().toISOString(),
      payload: { userId, service: 'demo' },
    },
    {
      getMessage: () => ({ properties: { userId: publisher, headers: {} } }),
    } as unknown as RmqContext,
  );

const statusOf = async (userId: string) =>
  (
    await db.execute<{ status: string }>(
      sql`select status from connections where user_id = ${userId}`,
    )
  ).rows[0]?.status;

/** A connected user whose access token expires in `expiresInMs`. */
async function connect(expiresInMs: number): Promise<{ userId: string; tokens: Tokens }> {
  const { access, refresh } = newTokens();
  const tokens: Tokens = {
    accessToken: access,
    accessTokenExpiresAt: new Date(Date.now() + expiresInMs),
    refreshToken: refresh,
    refreshTokenExpiresAt: new Date(Date.now() + 184 * 86400_000),
    scopes: [],
  };
  const userId = randomUUID();
  await store.save(userId, 'demo', tokens);
  return { userId, tokens };
}

const logs: string[] = [];

beforeAll(async () => {
  // Everything Nest's loggers print, to check no token ever reaches the logs.
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream);
    vi.spyOn(stream, 'write').mockImplementation((chunk: unknown, ...rest: unknown[]) => {
      logs.push(String(chunk));
      return write(chunk as string, ...(rest as []));
    });
  }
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
  await startProvider();
  store = new ConnectionsRepository(db, new TokenCipher(V1));
  const providers = new OAuthProviders({
    allowedHosts: ['127.0.0.1'],
    clientFor: () => CLIENT,
    allowInsecureRequests: true,
  });
  consumer = new CredentialsConsumer(new TokenIssuer(db, store, catalog, providers), messaging);
});

afterAll(async () => {
  vi.restoreAllMocks();
  provider?.close();
  await db?.$client.end();
  await pg?.stop();
});

beforeEach(() => {
  refreshCalls = 0;
  failNext = undefined;
});

// --- Tests -----------------------------------------------------------------------------------

test('a valid token is handed out as is', async () => {
  const { userId, tokens } = await connect(3600_000);
  expect(await request(userId)).toEqual({
    status: 'ok',
    accessToken: tokens.accessToken,
    expiresAt: tokens.accessTokenExpiresAt!.toISOString(),
  });
  expect(refreshCalls).toBe(0);
});

test('a token about to expire is refreshed first, and the new tokens are stored', async () => {
  const { userId, tokens } = await connect(60_000);
  const reply = await request(userId);
  expect(reply).toMatchObject({ status: 'ok' });
  expect(reply).not.toMatchObject({ accessToken: tokens.accessToken });
  expect(refreshCalls).toBe(1);

  const stored = (await store.find(userId, 'demo'))!;
  expect(reply).toMatchObject({ accessToken: stored.accessToken });
  expect(stored.refreshToken).not.toBe(tokens.refreshToken);
  expect(stored.accessTokenExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 7 * 3600_000);
  // The next request uses it without refreshing.
  expect(await request(userId)).toEqual(reply);
  expect(refreshCalls).toBe(1);
});

test('concurrent requests for an expired token make a single refresh', async () => {
  const { userId } = await connect(-1_000);
  const replies = await Promise.all([request(userId), request(userId), request(userId)]);
  expect(refreshCalls).toBe(1);
  expect(new Set(replies.map((r) => JSON.stringify(r))).size).toBe(1);
  expect(replies[0]).toMatchObject({ status: 'ok' });
});

test('a refresh token the provider refuses revokes the connection', async () => {
  const { userId, tokens } = await connect(-1_000);
  liveRefreshTokens.delete(tokens.refreshToken!); // the user revoked AREA on GitHub
  expect(await request(userId)).toEqual({ status: 'error', code: 'revoked' });
  const rows = await db.execute<{ status: string }>(
    sql`select status from connections where user_id = ${userId}`,
  );
  expect(rows.rows[0]?.status).toBe('revoked');
  // Revoked stays revoked, without asking the provider again.
  expect(await request(userId)).toEqual({ status: 'error', code: 'revoked' });
  expect(refreshCalls).toBe(1);
});

test('a provider outage is retryable and leaves the connection alone', async () => {
  const { userId } = await connect(-1_000);
  failNext = 'server_error';
  expect(await request(userId)).toEqual({ status: 'error', code: 'refresh_failed' });
  expect(await request(userId)).toMatchObject({ status: 'ok' });
});

test('no connection, and requests from another broker user, get not_connected', async () => {
  expect(await request(randomUUID())).toEqual({ status: 'error', code: 'not_connected' });
  const { userId } = await connect(3600_000);
  for (const publisher of ['connector-other', 'core', null]) {
    expect(await request(userId, publisher)).toEqual({
      status: 'error',
      code: 'not_connected',
    });
  }
  expect(refreshCalls).toBe(0);
});

test('a rejected token the provider still honours is refreshed, and stays connected', async () => {
  const { userId, tokens } = await connect(3600_000); // looks valid, but GitHub said 401
  await reject(userId);
  expect(refreshCalls).toBe(1);
  expect(await statusOf(userId)).toBe('connected');
  const reply = await request(userId);
  expect(reply).toMatchObject({ status: 'ok' });
  expect(reply).not.toMatchObject({ accessToken: tokens.accessToken });
});

test('a rejected token whose grant is gone revokes the connection', async () => {
  const { userId, tokens } = await connect(3600_000);
  liveRefreshTokens.delete(tokens.refreshToken!); // the user removed AREA on GitHub
  await reject(userId);
  expect(await statusOf(userId)).toBe('revoked');
  expect(await request(userId)).toEqual({ status: 'error', code: 'revoked' });
  // Reported again: nothing left to check, the provider is not asked.
  await reject(userId);
  expect(refreshCalls).toBe(1);
});

test('a rejected token during a provider outage leaves the connection alone', async () => {
  const { userId } = await connect(3600_000);
  failNext = 'server_error';
  await reject(userId);
  expect(await statusOf(userId)).toBe('connected');
});

test('a rejection from another broker user, or for nobody, changes nothing', async () => {
  const { userId } = await connect(3600_000);
  for (const publisher of ['connector-other', 'core', null]) await reject(userId, publisher);
  await reject(randomUUID());
  expect(refreshCalls).toBe(0);
  expect(await statusOf(userId)).toBe('connected');
});

test('a key rotation moves every row to the new key, so the old one can go', async () => {
  await connect(3600_000);
  const rotated = new ConnectionsRepository(
    db,
    new TokenCipher({
      current: 2,
      keys: new Map([
        [1, KEY_1],
        [2, KEY_2],
      ]),
    }),
  );
  expect(await rotated.countStale()).toBeGreaterThan(0);
  const moved = await new KeyRotation(rotated).run();
  expect(moved).toBeGreaterThan(0);
  expect(await rotated.countStale()).toBe(0);

  const v2Only = new ConnectionsRepository(
    db,
    new TokenCipher({ current: 2, keys: new Map([[2, KEY_2]]) }),
  );
  const rows = await db.execute<{ user_id: string }>(sql`select user_id from connections`);
  for (const { user_id } of rows.rows) {
    expect(await v2Only.find(user_id, 'demo')).toBeDefined();
  }
});

test('no token handed out by the provider ever reached the logs', () => {
  expect(handedOut.length).toBeGreaterThan(10);
  const printed = logs.join('');
  expect(printed).toContain('revoked'); // the warnings were captured
  for (const token of handedOut) expect(printed).not.toContain(token.slice(4, 16));
});
