// #124 against a real PostgreSQL with the whole AppModule: auth-kit's global guard, the gateway's
// Origin check, the login throttlers and Fastify's trust-proxy setting all run as in production.
// Two providers are swapped: the mailer (to read confirmation tokens) and Better Auth's Google
// verifier (a local RS256 key stands in for Google's).
import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { ConfigService } from '@area/config';
import { type Db, getDbToken, runMigrations } from '@area/db';
import { ConsoleLogger } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  type JWK,
  jwtVerify,
  type KeyObject,
  SignJWT,
} from 'jose';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { AppModule } from './app.module.ts';
import { type AuthOptions, createAuth } from '#modules/identity/auth.ts';
import { AUTH, VERIFICATION_MAILER } from '#modules/identity/identity.tokens.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
const WEB_ORIGIN = 'http://localhost'; // vitest.config.js
const GOOGLE_CLIENT_ID = 'test-web-client.apps.googleusercontent.com';
const PASSWORD = 'correct horse battery staple';

let pg: StartedPostgreSqlContainer;
let app: NestFastifyApplication;
let googleKey: KeyObject;
const mailbox = new Map<string, string>();
const logged: string[] = [];
const secrets = new Set<string>([PASSWORD]);

beforeAll(async () => {
  for (const level of ['debug', 'info', 'log', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' '));
    });
  }
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream);
    vi.spyOn(stream, 'write').mockImplementation(((
      chunk: string | Uint8Array,
      ...rest: unknown[]
    ) => {
      logged.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString());
      return Reflect.apply(write, stream, [chunk, ...rest]) as boolean;
    }) as typeof stream.write);
  }

  pg = await new PostgreSqlContainer(IMAGE).start();
  await runMigrations(
    [
      {
        name: 'identity',
        envPrefix: 'IDENTITY',
        migrationsFolder: fileURLToPath(
          new URL('./modules/identity/db/migrations', import.meta.url),
        ),
      },
    ],
    { env: { IDENTITY_MIGRATION_DATABASE_URL: pg.getConnectionUri() }, log: () => {} },
  );
  vi.stubEnv('IDENTITY_DATABASE_URL', pg.getConnectionUri());

  const pair = await generateKeyPair('RS256');
  googleKey = pair.privateKey;
  const jwks = createLocalJWKSet({
    keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' } as JWK],
  });

  const moduleRef = await Test.createTestingModule({ imports: [await AppModule.forRoot()] })
    // The testing module's default logger prints errors only: the log check needs real output.
    .setLogger(new ConsoleLogger())
    .overrideProvider(VERIFICATION_MAILER)
    .useValue((async ({ email, token }) => {
      mailbox.set(email, token);
    }) satisfies AuthOptions['sendVerificationEmail'])
    .overrideProvider(AUTH)
    .useFactory({
      inject: [getDbToken('identity'), ConfigService],
      factory: (db: Db, config: ConfigService) =>
        createAuth({
          db,
          secret: config.getOrThrow('BETTER_AUTH_SECRET'),
          baseUrl: config.getOrThrow('BETTER_AUTH_URL'),
          webOrigin: config.getOrThrow('WEB_ORIGIN'),
          google: {
            clientId: GOOGLE_CLIENT_ID,
            clientSecret: 'test-only',
            verifyIdToken: async (token) =>
              jwtVerify(token, jwks, {
                issuer: 'https://accounts.google.com',
                audience: GOOGLE_CLIENT_ID,
              }).then(
                () => true,
                () => false,
              ),
          },
          sendVerificationEmail: async ({ email, token }) => {
            mailbox.set(email, token);
          },
        }),
    })
    .compile();
  // Same adapter settings as create-app.ts.
  app = moduleRef.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter({ trustProxy: (_address, hop) => hop < 1 }),
    { logger: ['log', 'error', 'warn'] },
  );
  app.setGlobalPrefix('api');
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  vi.restoreAllMocks();
  await app?.close();
  await pg?.stop();
});

// Each request comes from a new client IP (as Traefik would report it), so the per-IP login
// budget only matters in the test that exercises it.
let ipCounter = 0;
const nextIp = () => `198.51.100.${(ipCounter += 1)}`;

const request = (
  method: 'GET' | 'POST',
  url: string,
  { headers = {}, body }: { headers?: Record<string, string>; body?: object } = {},
) =>
  app.inject({
    method,
    url,
    headers: { 'x-forwarded-for': nextIp(), ...headers },
    ...(body ? { payload: body } : {}),
  });

const login = (body: object, headers: Record<string, string> = {}) =>
  request('POST', '/api/auth/login', { body, headers });

/** Name of the session cookie and its value, as a `cookie` request header. */
const sessionCookie = (setCookie: string | string[] | undefined) => {
  const cookies = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const session = cookies.find((c) => c.includes('session_token='));
  expect(session, 'session cookie').toBeDefined();
  const pair = session!.split(';')[0]!;
  secrets.add(pair.split('=')[1]!);
  return pair;
};

async function confirmedUser(name: string) {
  const email = `${name}@example.test`;
  const res = await app
    .get(AUTH)
    .api.signUpEmail({ body: { email, password: PASSWORD, name, username: name } });
  await app.get(AUTH).api.verifyEmail({ query: { token: mailbox.get(email)! } });
  return { email, id: res.user.id, username: name };
}

describe('login', () => {
  test('web: email or username (any case) gives a cookie session, and /me returns the user', async () => {
    const ada = await confirmedUser('ada');
    for (const identifier of [ada.email, 'ADA']) {
      const res = await login({ identifier, password: PASSWORD, client: 'web' });
      expect(res.statusCode).toBe(200);
      const body = res.json<{ user: { id: string }; token?: string }>();
      expect(body.user).toEqual({
        id: ada.id,
        email: ada.email,
        username: 'ada',
        providers: ['credential'],
      });
      expect(body.token).toBeUndefined();
      expect(String(res.headers['set-cookie'])).toMatch(/HttpOnly/i);
      expect(String(res.headers['set-cookie'])).toMatch(/SameSite=Lax/i);

      const me = await request('GET', '/api/auth/me', {
        headers: { cookie: sessionCookie(res.headers['set-cookie']) },
      });
      expect(me.statusCode).toBe(200);
      expect(me.json()).toEqual(body.user);
    }
  });

  test('mobile: the token comes in the body, no cookie, and authenticates /me as Bearer', async () => {
    const bob = await confirmedUser('bob');
    const res = await login({ identifier: bob.email, password: PASSWORD, client: 'mobile' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['set-cookie']).toBeUndefined();
    const { token } = res.json<{ token: string }>();
    secrets.add(token);
    const me = await request('GET', '/api/auth/me', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(me.json<{ id: string }>().id).toBe(bob.id);
  });

  test('an unconfirmed account gets 403 email_not_confirmed, but only with the right password', async () => {
    const email = 'pending@example.test';
    await app
      .get(AUTH)
      .api.signUpEmail({ body: { email, password: PASSWORD, name: 'P', username: 'pending' } });
    const right = await login({ identifier: email, password: PASSWORD, client: 'web' });
    expect(right.statusCode).toBe(403);
    expect(right.json()).toMatchObject({ code: 'email_not_confirmed' });
    const wrong = await login({ identifier: email, password: 'not the password', client: 'web' });
    expect(wrong.statusCode).toBe(401);
  });

  test('a wrong password, an unknown email and an unknown username get the same 401', async () => {
    await confirmedUser('carol');
    const answers = await Promise.all(
      [
        { identifier: 'carol', password: 'wrong password!' },
        { identifier: 'nobody@example.test', password: PASSWORD },
        { identifier: 'nobody', password: PASSWORD },
      ].map((b) => login({ ...b, client: 'web' })),
    );
    for (const res of answers) {
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({
        type: 'about:blank',
        title: 'Unauthorized',
        status: 401,
        code: 'invalid_credentials',
        detail: 'Wrong identifier or password',
      });
    }
  });

  test('a malformed body gets 400 validation_failed, naming the missing field', async () => {
    const res = await login({ identifier: 'x', password: PASSWORD });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'validation_failed', errors: [{ path: 'client' }] });
  });
});

describe('logout', () => {
  test('web: revokes the session and clears the cookie', async () => {
    const dave = await confirmedUser('dave');
    const res = await login({ identifier: dave.email, password: PASSWORD, client: 'web' });
    const cookie = sessionCookie(res.headers['set-cookie']);
    const out = await request('POST', '/api/auth/logout', { headers: { cookie } });
    expect(out.statusCode).toBe(204);
    expect(String(out.headers['set-cookie'])).toMatch(/session_token=;/);
    expect((await request('GET', '/api/auth/me', { headers: { cookie } })).statusCode).toBe(401);
  });

  test('mobile: revokes the Bearer token', async () => {
    const erin = await confirmedUser('erin');
    const res = await login({ identifier: erin.email, password: PASSWORD, client: 'mobile' });
    const authorization = `Bearer ${res.json<{ token: string }>().token}`;
    expect(
      (await request('POST', '/api/auth/logout', { headers: { authorization } })).statusCode,
    ).toBe(204);
    expect((await request('GET', '/api/auth/me', { headers: { authorization } })).statusCode).toBe(
      401,
    );
  });

  test('without a session gets 401', async () => {
    expect((await request('POST', '/api/auth/logout')).statusCode).toBe(401);
  });
});

describe('global guard', () => {
  test('a protected route without a session, or with a forged one, gets 401', async () => {
    expect((await request('GET', '/api/auth/me')).statusCode).toBe(401);
    const forged = await request('GET', '/api/auth/me', {
      headers: { authorization: 'Bearer forged.token' },
    });
    expect(forged.statusCode).toBe(401);
  });

  test('public routes answer without a session', async () => {
    expect((await request('GET', '/api/ping')).statusCode).toBe(200);
  });

  test('Google ID token sign-in stays public, and its Bearer token authenticates /me', async () => {
    const idToken = await new SignJWT({ email: 'gina@example.test', email_verified: true })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setSubject('g-gina')
      .setIssuer('https://accounts.google.com')
      .setAudience(GOOGLE_CLIENT_ID)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(googleKey);
    const res = await request('POST', '/api/auth/google/id-token', { body: { idToken } });
    expect(res.statusCode).toBe(200);
    const { token } = res.json<{ token: string }>();
    secrets.add(token);
    const me = await request('GET', '/api/auth/me', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(me.json()).toMatchObject({ email: 'gina@example.test', providers: ['google'] });
  });
});

describe('Origin check', () => {
  test('refuses an unsafe request from another site, even with a valid cookie', async () => {
    const fay = await confirmedUser('fay');
    const res = await login({ identifier: fay.email, password: PASSWORD, client: 'web' });
    const cookie = sessionCookie(res.headers['set-cookie']);
    const evil = await request('POST', '/api/auth/logout', {
      headers: { cookie, origin: 'https://evil.example' },
    });
    expect(evil.statusCode).toBe(403);
    expect(evil.json()).toMatchObject({ code: 'foreign_origin' });
    // The session survived the forged request.
    expect((await request('GET', '/api/auth/me', { headers: { cookie } })).statusCode).toBe(200);
  });

  test('refuses a login from another site (login CSRF), accepts one from the web client', async () => {
    const gus = await confirmedUser('gus');
    const body = { identifier: gus.email, password: PASSWORD, client: 'web' };
    expect((await login(body, { origin: 'https://evil.example' })).statusCode).toBe(403);
    expect((await login(body, { origin: WEB_ORIGIN })).statusCode).toBe(200);
  });

  test('leaves safe requests alone', async () => {
    const res = await request('GET', '/api/ping', { headers: { origin: 'https://evil.example' } });
    expect(res.statusCode).toBe(200);
  });
});

describe('rate limits', () => {
  test('one client IP gets 429 after 20 login attempts in a minute', async () => {
    const headers = { 'x-forwarded-for': '203.0.113.7' };
    const statuses: number[] = [];
    let limited;
    for (let i = 0; i < 21; i += 1) {
      limited = await login(
        { identifier: `spray${i}@example.test`, password: PASSWORD, client: 'web' },
        headers,
      );
      statuses.push(limited.statusCode);
    }
    expect(statuses.slice(0, 20).every((s) => s === 401)).toBe(true);
    expect(statuses[20]).toBe(429);
    expect(limited?.json()).toEqual({
      type: 'about:blank',
      title: 'Too Many Requests',
      status: 429,
      code: 'too_many_requests',
      detail: 'Too many attempts, try again later',
    });
  });

  test('one account gets 429 after 10 attempts in 15 minutes, from any IP and any case', async () => {
    await confirmedUser('hank');
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      const identifier = i % 2 ? 'HANK' : ' hank ';
      statuses.push(
        (await login({ identifier, password: 'wrong guess!', client: 'web' })).statusCode,
      );
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe('logs', () => {
  // Runs last: every flow above has logged by now.
  test('never contain a password or a session token', () => {
    expect(secrets.size).toBeGreaterThan(5);
    const output = logged.join('\n');
    // Not vacuous: Nest's own logs were captured.
    expect(output).toContain('Mapped {/api/auth/login, POST} route');
    for (const secret of secrets) expect(output).not.toContain(secret);
  });
});
