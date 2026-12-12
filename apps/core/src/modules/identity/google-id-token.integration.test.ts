// POST /api/auth/google/id-token (#127) against a real PostgreSQL with the identity migrations.
// A local RS256 key stands in for Google's: the verifier checks signature, issuer, audience and
// expiry the way Better Auth checks Google's real tokens, and records the nonce it was given.
import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { type Db, runMigrations } from '@area/db';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  type JWK,
  jwtVerify,
  type KeyObject,
  SignJWT,
} from 'jose';
import { ZodValidationPipe } from 'nestjs-zod';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ProblemDetailsFilter } from '#modules/gateway/http/problem-details.filter.ts';
import { type AuthOptions, createAuth } from './auth.ts';
import { GoogleIdTokenController } from './google-id-token.controller.ts';
import * as schema from './identity.schema.ts';
import { AUTH } from './identity.tokens.ts';
import { LOGIN_THROTTLERS } from './login-throttling.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
const BASE_URL = 'http://localhost';
const WEB_CLIENT_ID = 'test-web-client.apps.googleusercontent.com';
const URL_PATH = '/api/auth/google/id-token';

let pg: StartedPostgreSqlContainer;
let db: Db & { $client: { end(): Promise<void> } };
let googleKey: KeyObject;
let otherKey: KeyObject;
let googleJwks: ReturnType<typeof createLocalJWKSet>;
/** Nonces the verifier received, in call order. */
const nonces: (string | undefined)[] = [];
const mailbox = new Map<string, string>();
let app: NestFastifyApplication;
let auth: ReturnType<typeof createAuth>;

const authOptions = (google: AuthOptions['google']): AuthOptions => ({
  db,
  secret: 'test-only-secret-test-only-secret-0123',
  baseUrl: BASE_URL,
  webOrigin: BASE_URL,
  ...(google ? { google } : {}),
  sendVerificationEmail: async ({ email, token }) => {
    mailbox.set(email, token);
  },
});

async function appWith(instance: ReturnType<typeof createAuth>) {
  const moduleRef = await Test.createTestingModule({
    imports: [ThrottlerModule.forRoot({ throttlers: LOGIN_THROTTLERS })],
    controllers: [GoogleIdTokenController],
    providers: [
      { provide: AUTH, useValue: instance },
      // core's global pipe and filter (AppModule).
      { provide: APP_PIPE, useClass: ZodValidationPipe },
      { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    ],
  }).compile();
  const nest = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  nest.setGlobalPrefix('api');
  await nest.init();
  await nest.getHttpAdapter().getInstance().ready();
  return nest;
}

beforeAll(async () => {
  pg = await new PostgreSqlContainer(IMAGE).start();
  await runMigrations(
    [
      {
        name: 'identity',
        envPrefix: 'IDENTITY',
        migrationsFolder: fileURLToPath(new URL('./db/migrations', import.meta.url)),
      },
    ],
    { env: { IDENTITY_MIGRATION_DATABASE_URL: pg.getConnectionUri() }, log: () => {} },
  );
  db = drizzle({ connection: pg.getConnectionUri() }) as typeof db;

  const pair = await generateKeyPair('RS256');
  googleKey = pair.privateKey;
  otherKey = (await generateKeyPair('RS256')).privateKey;
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
  googleJwks = createLocalJWKSet({ keys: [jwk] });

  auth = createAuth(
    authOptions({
      clientId: WEB_CLIENT_ID,
      clientSecret: 'test-only',
      verifyIdToken: async (token, nonce) => {
        nonces.push(nonce);
        try {
          const { payload } = await jwtVerify(token, googleJwks, {
            issuer: 'https://accounts.google.com',
            audience: WEB_CLIENT_ID,
          });
          return !nonce || payload.nonce === nonce;
        } catch {
          return false;
        }
      },
    }),
  );
  app = await appWith(auth);
});

afterAll(async () => {
  await app?.close();
  await db?.$client.end();
  await pg?.stop();
});

const idToken = (
  claims: Record<string, unknown>,
  { audience = WEB_CLIENT_ID, key = googleKey, expires = '5m' } = {},
) =>
  new SignJWT({ email_verified: true, name: 'Ada', ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .setIssuer('https://accounts.google.com')
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(expires)
    .sign(key);

const signIn = (body: unknown, target = app) =>
  target.inject({ method: 'POST', url: URL_PATH, payload: body as object });

const sessionUser = async (token: string) =>
  (await auth.api.getSession({ headers: new Headers({ authorization: `Bearer ${token}` }) }))?.user;

describe('a valid ID token', () => {
  test('returns a Bearer token for a new, confirmed account, and sets no cookie', async () => {
    const email = 'newcomer@example.test';
    const res = await signIn({ idToken: await idToken({ sub: 'g-new', email }) });
    expect(res.statusCode).toBe(200);
    expect(res.headers['set-cookie']).toBeUndefined();
    const { token } = res.json<{ token: string }>();
    expect(await sessionUser(token)).toMatchObject({ email, emailVerified: true });
  });

  test('reaches the same user on every sign-in with the same Google account', async () => {
    const claims = { sub: 'g-again', email: 'again@example.test' };
    const first = await signIn({ idToken: await idToken(claims) });
    const second = await signIn({ idToken: await idToken(claims) });
    const a = await sessionUser(first.json<{ token: string }>().token);
    const b = await sessionUser(second.json<{ token: string }>().token);
    expect(a?.id).toBeDefined();
    expect(b?.id).toBe(a?.id);
  });

  test('links to the confirmed local account with the same email', async () => {
    const email = 'local@example.test';
    const { user } = await auth.api.signUpEmail({
      body: { email, password: 'correct horse battery staple', name: 'Local', username: 'local' },
    });
    await auth.api.verifyEmail({ query: { token: mailbox.get(email)! } });
    const res = await signIn({ idToken: await idToken({ sub: 'g-local', email }) });
    expect(res.statusCode).toBe(200);
    expect((await sessionUser(res.json<{ token: string }>().token))?.id).toBe(user.id);
  });

  test('forwards the nonce to the verifier, which refuses a token without it', async () => {
    nonces.length = 0;
    const claims = { sub: 'g-nonce', email: 'nonce@example.test' };
    const ok = await signIn({ idToken: await idToken({ ...claims, nonce: 'n-1' }), nonce: 'n-1' });
    expect(ok.statusCode).toBe(200);
    const replay = await signIn({ idToken: await idToken(claims), nonce: 'n-2' });
    expect(replay.statusCode).toBe(401);
    expect(nonces).toEqual(['n-1', 'n-2']);
  });
});

describe('refused', () => {
  const bad = { sub: 'g-bad', email: 'bad@example.test' };
  test.each([
    ['another audience', () => idToken(bad, { audience: 'other.apps.googleusercontent.com' })],
    ['an expired token', () => idToken(bad, { expires: '-1m' })],
    ['a bad signature', () => idToken(bad, { key: otherKey })],
  ])('%s gets 401 and creates no account', async (_, token) => {
    expect((await signIn({ idToken: await token() })).statusCode).toBe(401);
    const rows = await db.select().from(schema.user).where(eq(schema.user.email, bad.email));
    expect(rows).toEqual([]);
  });

  test('a token whose email matches an unconfirmed local account gets 409, account untouched', async () => {
    const email = 'squatted@example.test';
    const { user } = await auth.api.signUpEmail({
      body: { email, password: 'correct horse battery staple', name: 'Sq', username: 'squatted' },
    });
    const res = await signIn({ idToken: await idToken({ sub: 'g-squat', email }) });
    expect(res.statusCode).toBe(409);
    const [row] = await db.select().from(schema.user).where(eq(schema.user.id, user.id));
    expect(row?.emailVerified).toBe(false);
  });

  test.each([[{}], [{ idToken: '' }], [{ idToken: 42 }]])(
    'a malformed body %j gets 400 validation_failed',
    async (body) => {
      const res = await signIn(body);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({
        code: 'validation_failed',
        errors: [{ path: 'idToken' }],
      });
    },
  );

  test('client-supplied profile fields are dropped, not trusted', async () => {
    const email = 'profile@example.test';
    const res = await signIn({
      idToken: await idToken({ sub: 'g-profile', email, name: 'From Google' }),
      user: { name: { firstName: 'Injected', lastName: 'Name' }, email: 'evil@example.test' },
      accessToken: 'client-chosen',
    });
    expect(res.statusCode).toBe(200);
    const user = await sessionUser(res.json<{ token: string }>().token);
    expect(user).toMatchObject({ email, name: 'From Google' });
    const [account] = await db
      .select({ accessToken: schema.account.accessToken })
      .from(schema.account)
      .where(eq(schema.account.userId, user!.id));
    expect(account?.accessToken).toBeNull();
  });
});

test('without Google configured, the endpoint answers 503', async () => {
  const bare = await appWith(createAuth(authOptions(undefined)));
  const res = await signIn(
    { idToken: await idToken({ sub: 'g-x', email: 'x@example.test' }) },
    bare,
  );
  expect(res.statusCode).toBe(503);
  await bare.close();
});
