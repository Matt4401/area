// PoC of the authentication ADR, against a real PostgreSQL (Testcontainers) with the committed
// identity migrations: each test is one claim the ADR relies on.
import { fileURLToPath } from 'node:url';
import { type Db, runMigrations } from '@area/db';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import Fastify from 'fastify';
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
import { type Auth, createAuth } from './auth.ts';
import { mountOAuthCallback } from './auth-callback.ts';
import * as schema from './identity.schema.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
const BASE_URL = 'http://localhost';
const GOOGLE_CLIENT_ID = 'test-web-client.apps.googleusercontent.com';
const PASSWORD = 'correct horse battery staple';

let pg: StartedPostgreSqlContainer;
let db: Db & { $client: { end(): Promise<void> } };
let auth: Auth;
/** Confirmation tokens captured from the mailer, by email. */
const mailbox = new Map<string, string>();
/** Locale each confirmation mail was sent in. */
const locales = new Map<string, string | undefined>();
/** Every signed session token a test handled, checked against the logs at the end. */
const issued = new Set<string>();
/** Everything written to the console or stdout/stderr while this file runs. */
const logged: string[] = [];

// Stand-in for Google's signing key: the test signs ID tokens, verifyIdToken checks them with
// the same rules core applies to Google's (signature, issuer, audience, expiry).
let googleKey: KeyObject;
let googleJwks: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  for (const level of ['debug', 'info', 'log', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logged.push(
        args.map((a) => (a instanceof Error ? (a.stack ?? a.message) : String(a))).join(' '),
      );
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
        migrationsFolder: fileURLToPath(new URL('./db/migrations', import.meta.url)),
      },
    ],
    { env: { IDENTITY_MIGRATION_DATABASE_URL: pg.getConnectionUri() }, log: () => {} },
  );
  db = drizzle({ connection: pg.getConnectionUri() }) as typeof db;

  const { privateKey, publicKey } = await generateKeyPair('RS256');
  googleKey = privateKey;
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256' };
  googleJwks = createLocalJWKSet({ keys: [jwk] });

  auth = createAuth({
    db,
    secret: 'test-only-secret-test-only-secret-0123',
    baseUrl: BASE_URL,
    webOrigin: BASE_URL,
    google: {
      clientId: GOOGLE_CLIENT_ID,
      clientSecret: 'test-only',
      verifyIdToken: async (token) => {
        try {
          await jwtVerify(token, googleJwks, {
            issuer: 'https://accounts.google.com',
            audience: GOOGLE_CLIENT_ID,
          });
          return true;
        } catch {
          return false;
        }
      },
    },
    sendVerificationEmail: async ({ email, token, locale }) => {
      mailbox.set(email, token);
      locales.set(email, locale);
    },
  });
});

afterAll(async () => {
  vi.restoreAllMocks();
  await db?.$client.end();
  await pg?.stop();
});

const googleIdToken = (claims: Record<string, unknown>, audience = GOOGLE_CLIENT_ID) =>
  new SignJWT({ email_verified: true, name: 'Ada', ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .setIssuer('https://accounts.google.com')
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(googleKey);

async function register(name: string) {
  const email = `${name}@example.test`;
  const { user } = await auth.api.signUpEmail({
    body: { email, password: PASSWORD, name, username: name },
  });
  return { email, id: user.id };
}

async function confirm(email: string) {
  const token = mailbox.get(email);
  expect(token, `confirmation mail for ${email}`).toBeDefined();
  await auth.api.verifyEmail({ query: { token: token! } });
}

const bearer = (token: string) => {
  issued.add(token);
  return new Headers({ authorization: `Bearer ${token}` });
};

describe('local accounts', () => {
  test('stores a scrypt hash of the password, never the password, under a UUID id', async () => {
    const { id } = await register('hash');
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    const [row] = await db
      .select({ password: schema.account.password })
      .from(schema.account)
      .where(eq(schema.account.userId, id));
    expect(row?.password).not.toContain(PASSWORD);
    expect(row?.password).toMatch(/^[0-9a-f]+:[0-9a-f]+$/); // salt:key, scrypt
  });

  test('refuses login before confirmation, then accepts email or username', async () => {
    const { email, id } = await register('ada');
    await expect(
      auth.api.signInEmail({ body: { email, password: PASSWORD } }),
    ).rejects.toMatchObject({ statusCode: 403, body: { code: 'EMAIL_NOT_VERIFIED' } });

    await confirm(email);
    const byEmail = await auth.api.signInEmail({ body: { email, password: PASSWORD } });
    const byUsername = await auth.api.signInUsername({
      body: { username: 'ADA', password: PASSWORD },
    });
    expect(byEmail.user.id).toBe(id);
    expect(byUsername?.user.id).toBe(id);
  });

  test('stores the locale given at sign-up and sends the mail in it, English by default', async () => {
    const email = 'locale-fr@example.test';
    const { user } = await auth.api.signUpEmail({
      body: { email, password: PASSWORD, name: 'fr', username: 'locale_fr', locale: 'fr' },
    });
    const { email: plain, id } = await register('locale_default');
    expect(locales.get(email)).toBe('fr');
    expect(locales.get(plain)).toBe('en');
    const rows = await db
      .select({ id: schema.user.id, locale: schema.user.locale })
      .from(schema.user)
      .where(inArray(schema.user.id, [user.id, id]));
    expect(Object.fromEntries(rows.map((r) => [r.id, r.locale]))).toEqual({
      [user.id]: 'fr',
      [id]: 'en',
    });
  });

  test('rejects a tampered confirmation token', async () => {
    const { email } = await register('tamper');
    const token = mailbox.get(email)!;
    await expect(
      auth.api.verifyEmail({ query: { token: `${token.slice(0, -2)}xx` } }),
    ).rejects.toMatchObject({ statusCode: 401 });
  });
});

describe('sessions', () => {
  test('a mobile login gets a Bearer token that auth.api.getSession accepts', async () => {
    const { email, id } = await register('mobile');
    await confirm(email);
    const { headers, response } = await auth.api.signInEmail({
      body: { email, password: PASSWORD },
      returnHeaders: true,
    });
    const token = headers.get('set-auth-token');
    expect(token).toBeTruthy();
    expect(headers.get('set-cookie')).toMatch(/HttpOnly/i);
    expect(headers.get('set-cookie')).toMatch(/SameSite=Lax/i);

    const session = await auth.api.getSession({ headers: bearer(token!) });
    expect(session?.user.id).toBe(id);

    // The database stores the raw token, but the client holds `token.signature`: a leaked row
    // is refused as a Bearer token (requireSignature) and cannot be forged without the secret.
    const [row] = await db
      .select({ token: schema.session.token })
      .from(schema.session)
      .where(eq(schema.session.userId, id));
    expect(row?.token).toBe(response.token);
    expect(token).not.toBe(row?.token);
    expect(await auth.api.getSession({ headers: bearer(row!.token) })).toBeNull();
    expect(await auth.api.getSession({ headers: bearer(`${row!.token}.forged`) })).toBeNull();

    await auth.api.signOut({ headers: bearer(token!) });
    expect(await auth.api.getSession({ headers: bearer(token!) })).toBeNull();
  });

  test('phantom token target: a session becomes a JWT that verifies against the JWKS', async () => {
    const { email, id } = await register('phantom');
    await confirm(email);
    const { headers } = await auth.api.signInEmail({
      body: { email, password: PASSWORD },
      returnHeaders: true,
    });
    const { token } = await auth.api.getToken({ headers: bearer(headers.get('set-auth-token')!) });
    const jwks = await auth.api.getJwks();
    const { payload } = await jwtVerify(token, createLocalJWKSet(jwks as { keys: JWK[] }), {
      issuer: BASE_URL,
      audience: BASE_URL,
    });
    expect(payload.sub).toBe(id);
  });
});

describe('Google', () => {
  const signInWithIdToken = (token: string) =>
    auth.api.signInSocial({ body: { provider: 'google', idToken: { token } } });

  test('a mobile ID token signs in and links to the confirmed local account', async () => {
    const { email, id } = await register('linked');
    await confirm(email);
    const result = await signInWithIdToken(await googleIdToken({ sub: 'google-linked', email }));
    expect(result).toMatchObject({ redirect: false, user: { id } });
    const providers = await db
      .select({ providerId: schema.account.providerId })
      .from(schema.account)
      .where(eq(schema.account.userId, id));
    expect(providers.map((p) => p.providerId).sort()).toEqual(['credential', 'google']);
  });

  test('an ID token for another audience is refused', async () => {
    const token = await googleIdToken({ sub: 'google-x', email: 'x@example.test' }, 'other');
    await expect(signInWithIdToken(token)).rejects.toMatchObject({ statusCode: 401 });
  });

  test('a new Google user gets a new confirmed account', async () => {
    const email = 'newcomer@example.test';
    const result = await signInWithIdToken(await googleIdToken({ sub: 'google-new', email }));
    expect(result).toMatchObject({ redirect: false, user: { email, emailVerified: true } });
  });

  test('refuses to link into an unconfirmed local account of the same email', async () => {
    const { email, id } = await register('squatted');
    const outcome = await signInWithIdToken(
      await googleIdToken({ sub: 'google-squatted', email }),
    ).then(
      (r) => ({ ok: true as const, userId: (r as { user: { id: string } }).user.id }),
      (e: { statusCode?: number; body?: { code?: string } }) => ({
        ok: false as const,
        status: e.statusCode,
        code: e.body?.code,
      }),
    );
    // Better Auth refuses rather than link into an unverified row (requireLocalEmailVerified,
    // soon unconditional). Squats are bounded by purging unconfirmed accounts after 24 h.
    expect(outcome).toEqual({ ok: false, status: 401, code: 'OAUTH_LINK_ERROR' });
    const [local] = await db.select().from(schema.user).where(eq(schema.user.id, id));
    expect(local?.emailVerified).toBe(false);
  });
});

describe('OAuth callback mount', () => {
  test('only the callback route reaches Better Auth, and it rejects a forged state', async () => {
    const app = Fastify();
    mountOAuthCallback(app, auth);
    const callback = await app.inject({
      url: '/api/auth/callback/google?state=forged&code=anything',
    });
    expect(callback.statusCode).toBe(302);
    expect(callback.headers.location).toMatch(/error=/);
    const signUp = await app.inject({ method: 'POST', url: '/api/auth/sign-up/email' });
    expect(signUp.statusCode).toBe(404);
    await app.close();
  });
});

describe('logs', () => {
  // Runs last (Vitest runs a file's tests in order): every flow above has logged by now.
  test('never contain a password, a confirmation token or a session token', async () => {
    const sessions = await db.select({ token: schema.session.token }).from(schema.session);
    const secrets = [PASSWORD, ...mailbox.values(), ...issued, ...sessions.map((s) => s.token)];
    expect(secrets.length).toBeGreaterThan(10);
    const output = logged.join('\n');
    for (const secret of secrets) expect(output).not.toContain(secret);
  });
});
