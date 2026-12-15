// Google sign-in on the web (#126): GET /api/auth/google/start, then Google's redirect to
// /api/auth/callback/google, against a real PostgreSQL with the identity migrations. Google's
// token endpoint is faked: it answers with an ID token signed by a local key, which the
// verifier checks like Google's (signature, issuer, audience).
import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { ConfigService } from '@area/config';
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
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { ProblemDetailsFilter } from '#modules/gateway/http/problem-details.filter.ts';
import { mountOAuthCallback } from './auth-callback.ts';
import { type AuthOptions, createAuth } from './auth.ts';
import { GoogleStartController } from './google-start.controller.ts';
import * as schema from './identity.schema.ts';
import { AUTH } from './identity.tokens.ts';
import { LOGIN_THROTTLING } from './login-throttling.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
const ORIGIN = 'http://localhost';
const CLIENT_ID = 'test-web-client.apps.googleusercontent.com';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

let pg: StartedPostgreSqlContainer;
let db: Db & { $client: { end(): Promise<void> } };
let googleKey: KeyObject;
let googleJwks: ReturnType<typeof createLocalJWKSet>;
const mailbox = new Map<string, string>();
let auth: ReturnType<typeof createAuth>;
let app: NestFastifyApplication;
let unconfigured: NestFastifyApplication;

const authOptions = (google: AuthOptions['google']): AuthOptions => ({
  db,
  secret: 'test-only-secret-test-only-secret-0123',
  baseUrl: ORIGIN,
  webOrigin: ORIGIN,
  ...(google ? { google } : {}),
  sendVerificationEmail: async ({ email, token }) => {
    mailbox.set(email, token);
  },
});

async function appWith(instance: ReturnType<typeof createAuth>) {
  const moduleRef = await Test.createTestingModule({
    imports: [ThrottlerModule.forRoot(LOGIN_THROTTLING)],
    controllers: [GoogleStartController],
    providers: [
      { provide: AUTH, useValue: instance },
      { provide: ConfigService, useValue: { getOrThrow: () => ORIGIN } },
      // core's global pipe and filter (AppModule).
      { provide: APP_PIPE, useClass: ZodValidationPipe },
      { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    ],
  }).compile();
  const nest = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  nest.setGlobalPrefix('api');
  mountOAuthCallback(nest.getHttpAdapter().getInstance(), instance);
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
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
  googleJwks = createLocalJWKSet({ keys: [jwk] });

  auth = createAuth(
    authOptions({
      clientId: CLIENT_ID,
      clientSecret: 'test-only',
      verifyIdToken: async (token) =>
        jwtVerify(token, googleJwks, {
          issuer: 'https://accounts.google.com',
          audience: CLIENT_ID,
        }).then(
          () => true,
          () => false,
        ),
    }),
  );
  app = await appWith(auth);
  unconfigured = await appWith(createAuth(authOptions(undefined)));
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await app?.close();
  await unconfigured?.close();
  await db?.$client.end();
  await pg?.stop();
});

/** Google's token endpoint, faked: any code gives an ID token for `claims`. */
function googleAnswers(claims: Record<string, unknown>) {
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith(GOOGLE_TOKEN_URL)) return realFetch(input, init);
    const idToken = await new SignJWT({ email_verified: true, name: 'Ada', ...claims })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setIssuer('https://accounts.google.com')
      .setAudience(CLIENT_ID)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(googleKey);
    return Response.json({
      access_token: 'google-access',
      id_token: idToken,
      expires_in: 3599,
      token_type: 'Bearer',
      scope: 'openid email profile',
    });
  });
}

const cookiesOf = (header: string | string[] | undefined) =>
  [header ?? []].flat().map((cookie) => cookie.split(';')[0]!);

/** Starts a sign-in like the web client's button, then comes back from Google with a code. */
async function signInWithGoogle(redirect = '/workflows', target = app) {
  const start = await target.inject({
    url: `/api/auth/google/start?redirect=${encodeURIComponent(redirect)}`,
  });
  const consent = new URL(start.headers.location as string);
  const cookies = cookiesOf(start.headers['set-cookie']);
  const callback = await target.inject({
    url: `/api/auth/callback/google?code=good-code&state=${consent.searchParams.get('state')}`,
    headers: { cookie: cookies.join('; ') },
  });
  return { start, consent, cookies, callback };
}

const sessionUser = async (setCookie: string | string[] | undefined) =>
  (
    await auth.api.getSession({
      headers: new Headers({ cookie: cookiesOf(setCookie).join('; ') }),
    })
  )?.user;

const errorOf = (location: unknown) => {
  const url = new URL(location as string);
  return { page: url.origin + url.pathname, error: url.searchParams.get('error') };
};

describe('start', () => {
  test("redirects to Google's consent page with PKCE, and binds the state to this browser", async () => {
    const start = await app.inject({ url: '/api/auth/google/start?redirect=/services' });
    expect(start.statusCode).toBe(302);
    const consent = new URL(start.headers.location as string);
    expect(consent.origin + consent.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(consent.searchParams)).toMatchObject({
      client_id: CLIENT_ID,
      redirect_uri: `${ORIGIN}/api/auth/callback/google`,
      response_type: 'code',
      code_challenge_method: 'S256',
    });
    expect(consent.searchParams.get('state')).toBeTruthy();
    expect(cookiesOf(start.headers['set-cookie']).join(' ')).toMatch(/state=/);
  });

  test.each(['//evil.test/x', '/\\evil.test', 'https://evil.test', 'workflows', '/a b'])(
    'refuses %s as redirect, before anything goes to Google',
    async (redirect) => {
      const start = await app.inject({
        url: `/api/auth/google/start?redirect=${encodeURIComponent(redirect)}`,
      });
      expect(start.statusCode).toBe(400);
      expect(start.json()).toMatchObject({ code: 'validation_failed' });
    },
  );

  test('without a Google client, sends the user back to the login page with an error', async () => {
    const start = await unconfigured.inject({ url: '/api/auth/google/start' });
    expect(start.statusCode).toBe(302);
    expect(errorOf(start.headers.location)).toEqual({
      page: `${ORIGIN}/login`,
      error: 'google_unavailable',
    });
  });
});

describe('callback', () => {
  test('a new Google user lands on the redirect page, signed in to a new confirmed account', async () => {
    const email = 'web-newcomer@example.test';
    googleAnswers({ sub: 'g-web-new', email });
    const { callback } = await signInWithGoogle('/services?tab=1');
    expect(callback.statusCode).toBe(302);
    expect(callback.headers.location).toBe(`${ORIGIN}/services?tab=1`);
    expect(await sessionUser(callback.headers['set-cookie'])).toMatchObject({
      email,
      emailVerified: true,
    });
  });

  test('a verified Google email reaches the confirmed local account with that email', async () => {
    const email = 'web-local@example.test';
    const { user } = await auth.api.signUpEmail({
      body: {
        email,
        password: 'correct horse battery staple',
        name: 'Local',
        username: 'weblocal',
      },
    });
    await auth.api.verifyEmail({ query: { token: mailbox.get(email)! } });
    googleAnswers({ sub: 'g-web-local', email });
    const { callback } = await signInWithGoogle();
    expect(callback.headers.location).toBe(`${ORIGIN}/workflows`);
    expect((await sessionUser(callback.headers['set-cookie']))?.id).toBe(user.id);
  });

  test('an unconfirmed local account with that email is refused and left unchanged', async () => {
    const email = 'web-squatted@example.test';
    const { user } = await auth.api.signUpEmail({
      body: { email, password: 'correct horse battery staple', name: 'Sq', username: 'websquat' },
    });
    googleAnswers({ sub: 'g-web-squat', email });
    const { callback } = await signInWithGoogle();
    expect(errorOf(callback.headers.location)).toEqual({
      page: `${ORIGIN}/login`,
      error: 'account_not_linked',
    });
    expect(cookiesOf(callback.headers['set-cookie']).join(' ')).not.toMatch(/session_token=\w/);
    const [local] = await db.select().from(schema.user).where(eq(schema.user.id, user.id));
    expect(local?.emailVerified).toBe(false);
    const google = await db.select().from(schema.account).where(eq(schema.account.userId, user.id));
    expect(google.map((a) => a.providerId)).toEqual(['credential']);
  });

  test('a state is single use, and only works in the browser that started it', async () => {
    googleAnswers({ sub: 'g-web-replay', email: 'web-replay@example.test' });
    const { consent, cookies, callback } = await signInWithGoogle();
    expect(callback.headers.location).toBe(`${ORIGIN}/workflows`);
    const state = consent.searchParams.get('state');

    const replay = await app.inject({
      url: `/api/auth/callback/google?code=good-code&state=${state}`,
      headers: { cookie: cookies.join('; ') },
    });
    expect(errorOf(replay.headers.location).page).toBe(`${ORIGIN}/login`);

    // Another browser (no state cookie) bringing back a fresh state.
    const other = await app.inject({ url: '/api/auth/google/start' });
    const otherState = new URL(other.headers.location as string).searchParams.get('state');
    const foreign = await app.inject({
      url: `/api/auth/callback/google?code=good-code&state=${otherState}`,
    });
    expect(errorOf(foreign.headers.location).page).toBe(`${ORIGIN}/login`);
    expect(errorOf(foreign.headers.location).error).toBeTruthy();
  });

  test('a forged state or a refusal at Google ends on the login page, never on a 404', async () => {
    const forged = await app.inject({ url: '/api/auth/callback/google?state=forged&code=x' });
    expect(forged.statusCode).toBe(302);
    expect(errorOf(forged.headers.location)).toMatchObject({ page: `${ORIGIN}/login` });

    const start = await app.inject({ url: '/api/auth/google/start' });
    const state = new URL(start.headers.location as string).searchParams.get('state');
    const refused = await app.inject({
      url: `/api/auth/callback/google?error=access_denied&state=${state}`,
      headers: { cookie: cookiesOf(start.headers['set-cookie']).join('; ') },
    });
    expect(errorOf(refused.headers.location)).toEqual({
      page: `${ORIGIN}/login`,
      error: 'access_denied',
    });
  });
});
