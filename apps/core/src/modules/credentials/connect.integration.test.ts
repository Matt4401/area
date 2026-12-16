// Connecting and disconnecting a service (#188, ADR-0023): the real controller, store and
// oauth4webapi against a real PostgreSQL and a fake OAuth2 provider that checks PKCE, the client
// secret and the redirect URI the way GitHub does.
import 'reflect-metadata';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { AUTHENTICATOR, AuthGuard } from '@area/auth-kit';
import { ConfigService } from '@area/config';
import type { ManifestAuth } from '@area/contracts';
import { type Db, getDbToken, runMigrations } from '@area/db';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { CatalogReader } from '#modules/catalog/catalog.reader.ts';
import { ProblemDetailsFilter } from '#modules/gateway/http/problem-details.filter.ts';
import { ConnectionsController } from './connections.controller.ts';
import { ConnectionsRepository } from './connections.repository.ts';
import { Connections } from './connections.service.ts';
import { OAUTH_SETTINGS, OAuthProviders, type OAuthSettings } from './oauth-providers.ts';
import { PendingAuthorizations } from './pending-authorizations.repository.ts';
import { TokenCipher } from './token-cipher.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
const PUBLIC_URL = 'http://localhost';
const CLIENT = { id: 'test-client-id', secret: 'test-only-client-secret' };

let pg: StartedPostgreSqlContainer;
let db: Db & { $client: { end(): Promise<void> } };
let app: NestFastifyApplication;
let provider: Server;
let providerUrl: string;

// --- Fake provider ---------------------------------------------------------------------------

interface Grant {
  challenge: string;
  redirectUri: string;
}
/** Codes the provider issued, single use like GitHub's. */
const grants = new Map<string, Grant>();
/** Access tokens the provider issued, and those revoked through RFC 7009. */
const issued: string[] = [];
const revoked: string[] = [];

/** What the user does on the consent page: approve, and come back with a code. */
function approve(consentPage: URL): URL {
  const code = randomBytes(10).toString('hex');
  grants.set(code, {
    challenge: consentPage.searchParams.get('code_challenge')!,
    redirectUri: consentPage.searchParams.get('redirect_uri')!,
  });
  const back = new URL(consentPage.searchParams.get('redirect_uri')!);
  back.searchParams.set('code', code);
  back.searchParams.set('state', consentPage.searchParams.get('state')!);
  return back;
}

function startProvider(): Promise<void> {
  provider = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      const form = new URLSearchParams(body);
      const json = (status: number, payload: object) => {
        res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(payload));
      };
      if (form.get('client_id') !== CLIENT.id || form.get('client_secret') !== CLIENT.secret) {
        return json(401, { error: 'invalid_client' });
      }
      if (req.url === '/revoke') {
        revoked.push(form.get('token')!);
        return json(200, {});
      }
      const grant = grants.get(form.get('code') ?? '');
      grants.delete(form.get('code') ?? '');
      const challenge = createHash('sha256')
        .update(form.get('code_verifier') ?? '')
        .digest('base64url');
      if (
        req.url !== '/token' ||
        !grant ||
        grant.challenge !== challenge ||
        grant.redirectUri !== form.get('redirect_uri')
      ) {
        return json(400, { error: 'invalid_grant' });
      }
      const accessToken = `ghu_${randomBytes(18).toString('hex')}`;
      issued.push(accessToken);
      json(200, {
        access_token: accessToken,
        token_type: 'bearer',
        expires_in: 28800,
        refresh_token: `ghr_${randomBytes(30).toString('hex')}`,
        refresh_token_expires_in: 15897600,
        scope: '',
      });
    });
  });
  return new Promise((resolve) =>
    provider.listen(0, '127.0.0.1', () => {
      providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
      resolve();
    }),
  );
}

// --- App -------------------------------------------------------------------------------------

const oauth2 = (): ManifestAuth => ({
  type: 'oauth2',
  scopes: ['repo'],
  authorizationUrl: `${providerUrl}/authorize`,
  tokenUrl: `${providerUrl}/token`,
  revocationUrl: `${providerUrl}/revoke`,
});
/** The catalogue: `demo` (OAuth2), `plain` (no auth), `unconfigured` (OAuth2, no client). */
const manifests = () =>
  new Map<string, { name: string; auth: ManifestAuth }>([
    ['demo', { name: 'demo', auth: oauth2() }],
    ['plain', { name: 'plain', auth: { type: 'none' } }],
    ['unconfigured', { name: 'unconfigured', auth: oauth2() }],
  ]);
const catalog = {
  services: async () => [...manifests().values()].map((manifest) => ({ manifest })),
  service: async (name: string) => {
    const manifest = manifests().get(name);
    return manifest && { manifest };
  },
};
/** The `demo` service's install URL; most tests have none. */
let installUrl: string | undefined;
const settings: OAuthSettings = {
  allowedHosts: ['127.0.0.1', 'provider.example'],
  clientFor: (service) => (service === 'demo' ? CLIENT : undefined),
  allowInsecureRequests: true,
  installUrlFor: () => installUrl,
};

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
  await startProvider();

  const moduleRef = await Test.createTestingModule({
    controllers: [ConnectionsController],
    providers: [
      Connections,
      ConnectionsRepository,
      PendingAuthorizations,
      OAuthProviders,
      { provide: OAUTH_SETTINGS, useValue: settings },
      { provide: getDbToken('credentials'), useValue: db },
      {
        provide: TokenCipher,
        useValue: new TokenCipher({ current: 1, keys: new Map([[1, randomBytes(32)]]) }),
      },
      { provide: CatalogReader, useValue: catalog },
      { provide: ConfigService, useValue: { getOrThrow: () => PUBLIC_URL } },
      // A user per `x-test-user` header; no header, no session.
      {
        provide: AUTHENTICATOR,
        useValue: {
          authenticate: async (headers: Record<string, unknown>) =>
            typeof headers['x-test-user'] === 'string' ? { userId: headers['x-test-user'] } : null,
        },
      },
      { provide: APP_GUARD, useClass: AuthGuard },
      { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    ],
  }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  app.setGlobalPrefix('api');
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app?.close();
  provider?.close();
  await db?.$client.end();
  await pg?.stop();
});

beforeEach(async () => {
  installUrl = undefined;
  await db.execute(sql`truncate connections, pending_authorizations`);
});

const as = (userId: string) => ({ 'x-test-user': userId });

async function authorize(userId: string, service = 'demo'): Promise<URL> {
  const res = await app.inject({
    method: 'GET',
    url: `/api/connections/${service}/authorize`,
    headers: as(userId),
  });
  expect(res.statusCode).toBe(302);
  return new URL(res.headers.location as string);
}

async function callback(userId: string, back: URL): Promise<URL> {
  const res = await app.inject({
    method: 'GET',
    url: `${back.pathname}${back.search}`,
    headers: as(userId),
  });
  expect(res.statusCode).toBe(302);
  return new URL(res.headers.location as string);
}

const result = (page: URL) => [page.pathname, page.searchParams.get('result')];

async function statusOf(userId: string, service = 'demo') {
  const res = await app.inject({ method: 'GET', url: '/api/connections', headers: as(userId) });
  expect(res.statusCode).toBe(200);
  return res
    .json<{ connections: { service: string; status: string; connectable: boolean }[] }>()
    .connections.find((c) => c.service === service);
}

// --- Tests -----------------------------------------------------------------------------------

test('connecting stores the tokens and lists the service as connected', async () => {
  const alice = randomUUID();
  expect(await statusOf(alice)).toEqual({
    service: 'demo',
    status: 'not_connected',
    connectable: true,
  });

  const consent = await authorize(alice);
  expect(consent.origin + consent.pathname).toBe(`${providerUrl}/authorize`);
  expect(Object.fromEntries(consent.searchParams)).toMatchObject({
    response_type: 'code',
    client_id: CLIENT.id,
    redirect_uri: `${PUBLIC_URL}/api/connections/demo/callback`,
    code_challenge_method: 'S256',
    scope: 'repo',
  });
  expect(consent.searchParams.get('state')).toMatch(/^[\w-]{43}$/);
  expect(consent.toString()).not.toContain(CLIENT.secret);

  const page = await callback(alice, approve(consent));
  expect(page.origin).toBe(PUBLIC_URL);
  expect(result(page)).toEqual(['/connections', 'connected']);
  expect(page.searchParams.get('service')).toBe('demo');
  expect(await statusOf(alice)).toMatchObject({ status: 'connected' });

  const stored = await app.get(ConnectionsRepository).find(alice, 'demo');
  expect(stored?.accessToken).toBe(issued.at(-1));
  expect(stored?.refreshToken).toMatch(/^ghr_/);
  expect(stored?.accessTokenExpiresAt?.getTime()).toBeGreaterThan(Date.now() + 7 * 3600_000);
});

test('a first connection goes on to the install page, a reconnection does not', async () => {
  installUrl = 'https://provider.example/apps/area/installations/new';
  const alice = randomUUID();
  expect(await statusOf(alice)).toMatchObject({ installUrl });

  // Refused: nothing to install, back to the web page.
  const consent = await authorize(alice);
  const refused = new URL(consent.searchParams.get('redirect_uri')!);
  refused.searchParams.set('error', 'access_denied');
  refused.searchParams.set('state', consent.searchParams.get('state')!);
  expect(result(await callback(alice, refused))).toEqual(['/connections', 'access_denied']);

  const page = await callback(alice, approve(await authorize(alice)));
  expect(page.toString()).toBe(installUrl);
  // Connected already, whether or not the user finishes on that page.
  expect(await statusOf(alice)).toMatchObject({ status: 'connected' });

  const again = await callback(alice, approve(await authorize(alice)));
  expect(result(again)).toEqual(['/connections', 'connected']);
});

test('a callback whose state is missing, forged, expired or from another user stores nothing', async () => {
  const [alice, mallory] = [randomUUID(), randomUUID()];

  // Missing.
  const consent = await authorize(alice);
  const back = approve(consent);
  const noState = new URL(back);
  noState.searchParams.delete('state');
  expect(result(await callback(alice, noState))).toEqual(['/connections', 'invalid_state']);

  // Started by Alice, delivered to Mallory's session: refused, and Alice's own still works.
  expect(result(await callback(mallory, back))).toEqual(['/connections', 'invalid_state']);
  expect(await statusOf(mallory)).toMatchObject({ status: 'not_connected' });
  expect(result(await callback(alice, back))).toEqual(['/connections', 'connected']);
  await db.execute(sql`truncate connections`);

  // Forged: a state nobody started.
  const forged = approve(await authorize(alice));
  forged.searchParams.set('state', 'x'.repeat(43));
  expect(result(await callback(alice, forged))).toEqual(['/connections', 'invalid_state']);

  // Expired.
  const late = approve(await authorize(alice));
  await db.execute(sql`update pending_authorizations set expires_at = now() - interval '1 second'`);
  expect(result(await callback(alice, late))).toEqual(['/connections', 'invalid_state']);

  expect(await statusOf(alice)).toMatchObject({ status: 'not_connected' });
  expect(await statusOf(mallory)).toMatchObject({ status: 'not_connected' });
});

test('a state is single use: the valid callback works once', async () => {
  const alice = randomUUID();
  const back = approve(await authorize(alice));
  expect(result(await callback(alice, back))).toEqual(['/connections', 'connected']);
  expect(result(await callback(alice, back))).toEqual(['/connections', 'invalid_state']);
});

test('the user refusing, or a code the provider rejects, connects nothing', async () => {
  const alice = randomUUID();
  const consent = await authorize(alice);
  const refused = new URL(consent.searchParams.get('redirect_uri')!);
  refused.searchParams.set('error', 'access_denied');
  refused.searchParams.set('state', consent.searchParams.get('state')!);
  expect(result(await callback(alice, refused))).toEqual(['/connections', 'access_denied']);

  const bad = approve(await authorize(alice));
  bad.searchParams.set('code', 'not-a-code-the-provider-issued');
  expect(result(await callback(alice, bad))).toEqual(['/connections', 'exchange_failed']);
  expect(await statusOf(alice)).toMatchObject({ status: 'not_connected' });
});

test('disconnecting revokes at the provider and deletes the tokens', async () => {
  const alice = randomUUID();
  await callback(alice, approve(await authorize(alice)));
  const { refreshToken } = (await app.get(ConnectionsRepository).find(alice, 'demo'))!;

  const res = await app.inject({
    method: 'DELETE',
    url: '/api/connections/demo',
    headers: as(alice),
  });
  expect(res.statusCode).toBe(204);
  expect(revoked).toContain(refreshToken);
  expect(await app.get(ConnectionsRepository).find(alice, 'demo')).toBeUndefined();
  expect(await statusOf(alice)).toMatchObject({ status: 'not_connected' });

  // Idempotent.
  const again = await app.inject({
    method: 'DELETE',
    url: '/api/connections/demo',
    headers: as(alice),
  });
  expect(again.statusCode).toBe(204);
});

test('unknown, non-OAuth2 and unconfigured services are refused before any redirect', async () => {
  const alice = randomUUID();
  for (const service of ['nope', 'plain', 'NOT..valid']) {
    const res = await app.inject({
      method: 'GET',
      url: `/api/connections/${service}/authorize`,
      headers: as(alice),
    });
    expect(res.statusCode, service).toBe(404);
    expect(res.json()).toMatchObject({ code: 'unknown_service' });
  }
  const res = await app.inject({
    method: 'GET',
    url: '/api/connections/unconfigured/authorize',
    headers: as(alice),
  });
  expect(res.statusCode).toBe(409);
  expect(res.json()).toMatchObject({ code: 'not_connectable' });
  expect(await statusOf(alice, 'unconfigured')).toMatchObject({ connectable: false });
  expect(await statusOf(alice, 'plain')).toBeUndefined();
});

test('every route needs a session', async () => {
  for (const [method, url] of [
    ['GET', '/api/connections'],
    ['GET', '/api/connections/demo/authorize'],
    ['GET', '/api/connections/demo/callback?code=x&state=y'],
    ['DELETE', '/api/connections/demo'],
  ] as const) {
    expect((await app.inject({ method, url })).statusCode, `${method} ${url}`).toBe(401);
  }
});
