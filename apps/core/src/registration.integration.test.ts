// #125 end to end: the whole AppModule against a real PostgreSQL, with the real SMTP mailer
// sending to Mailpit (same image as compose.dev.yaml). Nothing is swapped: the token a test
// confirms with is the one read from the mail.
import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { type Db, getDbToken, runMigrations } from '@area/db';
import { ConsoleLogger } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { CronExpression, SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { SignJWT } from 'jose';
import { GenericContainer, type StartedTestContainer, Wait } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { AppModule } from './app.module.ts';
import { RUN_RETENTION_JOB } from '#modules/scheduler/run-retention.job.ts';
import {
  PURGE_JOB,
  UnconfirmedAccountsPurge,
} from '#modules/identity/unconfirmed-accounts.purge.ts';

// An app-level test: it reads identity's table with SQL, not through the module's schema,
// which only identity may import (ADR-0006).
const usersByEmail = async (email: string) =>
  (
    await db.execute<{ id: string; username: string }>(
      sql`select id, username from "user" where email = ${email}`,
    )
  ).rows;

const POSTGRES = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
const MAILPIT = 'axllent/mailpit:v1.35.0'; // same tag as compose.dev.yaml
const SECRET = 'test-only-secret-test-only-secret-0123'; // vitest.config.js
const PASSWORD = 'correct horse battery staple';

let pg: StartedPostgreSqlContainer;
let mailpit: StartedTestContainer;
let app: NestFastifyApplication;
let db: Db;
const logged: string[] = [];
const secrets = new Set<string>([PASSWORD]);

beforeAll(async () => {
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

  [pg, mailpit] = await Promise.all([
    new PostgreSqlContainer(POSTGRES).start(),
    new GenericContainer(MAILPIT)
      .withExposedPorts(1025, 8025)
      .withWaitStrategy(Wait.forHttp('/livez', 8025))
      .start(),
  ]);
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
  vi.stubEnv('SMTP_HOST', mailpit.getHost());
  vi.stubEnv('SMTP_PORT', String(mailpit.getMappedPort(1025)));

  const moduleRef = await Test.createTestingModule({ imports: [await AppModule.forRoot()] })
    // The testing module's default logger prints errors only: the log check needs real output.
    .setLogger(new ConsoleLogger())
    .compile();
  // Same adapter settings as create-app.ts.
  app = moduleRef.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter({ trustProxy: (_address, hop) => hop < 1 }),
    { logger: ['log', 'error', 'warn'] },
  );
  app.setGlobalPrefix('api');
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  db = app.get(getDbToken('identity'));
});

afterAll(async () => {
  vi.restoreAllMocks();
  await app?.close();
  await Promise.all([pg?.stop(), mailpit?.stop()]);
});

// Each request comes from a new client IP, so only the rate-limit tests hit the per-IP budget.
let ipCounter = 0;
const nextIp = () => `198.51.100.${(ipCounter += 1)}`;

const post = (url: string, body: object, ip = nextIp()) =>
  app.inject({ method: 'POST', url, headers: { 'x-forwarded-for': ip }, payload: body });

const register = (name: string, extra: object = {}, ip?: string) =>
  post(
    '/api/auth/register',
    { username: name, email: `${name}@example.test`, password: PASSWORD, locale: 'en', ...extra },
    ip,
  );

interface Summary {
  ID: string;
  Subject: string;
  To: { Address: string }[];
}

/** Every mail Mailpit received for this address, oldest first, with its text body. */
async function mailsTo(address: string) {
  const api = `http://${mailpit.getHost()}:${mailpit.getMappedPort(8025)}/api/v1`;
  const { messages } = (await (await fetch(`${api}/messages?limit=500`)).json()) as {
    messages: Summary[];
  };
  const mine = messages.filter((m) => m.To.some((r) => r.Address === address)).reverse();
  return Promise.all(
    mine.map(async (m) => ({
      subject: m.Subject,
      text: ((await (await fetch(`${api}/message/${m.ID}`)).json()) as { Text: string }).Text,
    })),
  );
}

/** The token in the last confirmation mail sent to this address. */
async function tokenFor(address: string) {
  const mails = await mailsTo(address);
  const match = /\/confirm\?token=(\S+)/.exec(mails.at(-1)?.text ?? '');
  expect(match, `confirmation link mailed to ${address}`).not.toBeNull();
  const token = decodeURIComponent(match![1]!);
  secrets.add(token);
  return token;
}

const loginStatus = async (identifier: string) =>
  (await post('/api/auth/login', { identifier, password: PASSWORD, client: 'mobile' })).statusCode;

describe('register and confirm', () => {
  test('the mail arrives in the chosen language, and posting its token confirms the account', async () => {
    const res = await register('ada', { locale: 'fr' });
    expect(res.statusCode).toBe(202);
    expect(res.body).toBe('');
    expect(await loginStatus('ada')).toBe(403);

    const [mail] = await mailsTo('ada@example.test');
    expect(mail?.subject).toBe('Confirmez votre compte AREA');
    const confirmed = await post('/api/auth/confirm', {
      token: await tokenFor('ada@example.test'),
    });
    expect(confirmed.statusCode).toBe(204);
    expect(await loginStatus('ada')).toBe(200);
    expect(await loginStatus('ada@example.test')).toBe(200);
  });

  test('confirming twice is not an error', async () => {
    await register('twice');
    const token = await tokenFor('twice@example.test');
    expect((await post('/api/auth/confirm', { token })).statusCode).toBe(204);
    expect((await post('/api/auth/confirm', { token })).statusCode).toBe(204);
  });

  test('a tampered token gets 400 confirmation_invalid', async () => {
    await register('tampered');
    const token = await tokenFor('tampered@example.test');
    const res = await post('/api/auth/confirm', { token: `${token.slice(0, -3)}abc` });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'confirmation_invalid' });
    expect(await loginStatus('tampered')).toBe(403);
  });

  test('an expired token gets 400 confirmation_expired', async () => {
    await register('late');
    const [row] = await usersByEmail('late@example.test');
    // What Better Auth signs, issued 25 h ago with its 24 h lifetime.
    const expired = await new SignJWT({ email: 'late@example.test', userId: row!.id })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt(Math.floor(Date.now() / 1000) - 25 * 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
      .sign(new TextEncoder().encode(SECRET));
    const res = await post('/api/auth/confirm', { token: expired });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'confirmation_expired' });
  });

  test('a token signed with another secret gets 400 confirmation_invalid', async () => {
    await register('forged');
    const [row] = await usersByEmail('forged@example.test');
    const forged = await new SignJWT({ email: 'forged@example.test', userId: row!.id })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('another-secret-another-secret-0123456'));
    const res = await post('/api/auth/confirm', { token: forged });
    expect(res.json()).toMatchObject({ status: 400, code: 'confirmation_invalid' });
  });
});

describe('taken names', () => {
  test('a taken username gets 409 username_taken, whatever its case', async () => {
    await register('grace');
    const res = await register('GRACE', { email: 'other-grace@example.test' });
    expect(res.statusCode).toBe(409);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.json()).toEqual({
      type: 'about:blank',
      title: 'Conflict',
      status: 409,
      code: 'username_taken',
      detail: 'Username already taken',
    });
  });

  test('a taken email gets the same 202 as a new one, and no account or mail', async () => {
    await register('hopper');
    const before = (await mailsTo('hopper@example.test')).length;
    const res = await register('hopper2', { email: 'hopper@example.test' });
    expect(res.statusCode).toBe(202);
    expect(res.body).toBe('');
    const rows = await usersByEmail('hopper@example.test');
    expect(rows.map((r) => r.username)).toEqual(['hopper']);
    expect(await mailsTo('hopper@example.test')).toHaveLength(before);
  });

  test('an invalid body gets 400 validation_failed, one entry per field', async () => {
    const res = await post('/api/auth/register', {
      username: 'no spaces',
      email: 'nope',
      password: 'short',
      locale: 'de',
    });
    expect(res.statusCode).toBe(400);
    const { code, errors } = res.json<{ code: string; errors: { path: string }[] }>();
    expect(code).toBe('validation_failed');
    expect(errors.map((e) => e.path).sort()).toEqual(['email', 'locale', 'password', 'username']);
  });
});

describe('resend', () => {
  test('answers the same for an unconfirmed, a confirmed and an unknown address', async () => {
    await register('lin');
    await register('mae');
    await post('/api/auth/confirm', { token: await tokenFor('mae@example.test') });

    const answers = await Promise.all(
      ['lin@example.test', 'mae@example.test', 'nobody@example.test'].map((email) =>
        post('/api/auth/confirm/resend', { email }),
      ),
    );
    for (const res of answers) {
      expect(res.statusCode).toBe(202);
      expect(res.body).toBe('');
    }
    expect(await mailsTo('lin@example.test')).toHaveLength(2);
    expect(await mailsTo('mae@example.test')).toHaveLength(1);
    expect(await mailsTo('nobody@example.test')).toHaveLength(0);
  });

  test('the new link confirms the account', async () => {
    await register('noor');
    await post('/api/auth/confirm/resend', { email: 'noor@example.test' });
    expect(
      (await post('/api/auth/confirm', { token: await tokenFor('noor@example.test') })).statusCode,
    ).toBe(204);
    expect(await loginStatus('noor')).toBe(200);
  });
});

describe('rate limits', () => {
  test('one client IP gets 429 after 10 registrations in an hour', async () => {
    const ip = '203.0.113.9';
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) statuses.push((await register(`burst${i}`, {}, ip)).statusCode);
    expect(statuses.slice(0, 10).every((s) => s === 202)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  test('one address gets 429 after 3 resends in an hour, from any IP', async () => {
    await register('pia');
    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const email = i % 2 ? 'PIA@example.test' : ' pia@example.test';
      statuses.push((await post('/api/auth/confirm/resend', { email: email.trim() })).statusCode);
    }
    expect(statuses).toEqual([202, 202, 202, 429]);
    const limited = await post('/api/auth/confirm/resend', { email: 'pia@example.test' });
    expect(limited.json()).toMatchObject({ status: 429, code: 'too_many_requests' });
  });
});

describe('purge of run data', () => {
  test('runs hourly as a registered cron job', () => {
    const job = app.get(SchedulerRegistry).getCronJob(RUN_RETENTION_JOB);
    expect(job.cronTime.source).toBe(CronExpression.EVERY_HOUR);
  });
});

describe('purge of unconfirmed accounts', () => {
  const age = (email: string, hours: number) =>
    db.execute(
      sql`update "user" set created_at = ${new Date(Date.now() - hours * 3600_000)} where email = ${email}`,
    );
  const exists = async (email: string) => (await usersByEmail(email)).length === 1;

  test('runs hourly as a registered cron job', () => {
    const job = app.get(SchedulerRegistry).getCronJob(PURGE_JOB);
    expect(job.cronTime.source).toBe(CronExpression.EVERY_HOUR);
  });

  test('deletes accounts unconfirmed after 24 h, keeps confirmed and recent ones', async () => {
    await register('quinn');
    await register('rosa');
    await register('sam');
    await post('/api/auth/confirm', { token: await tokenFor('rosa@example.test') });
    await age('quinn@example.test', 25);
    await age('rosa@example.test', 25);
    await age('sam@example.test', 23);

    expect(await app.get(UnconfirmedAccountsPurge).purge()).toBeGreaterThanOrEqual(1);
    expect(await exists('quinn@example.test')).toBe(false);
    expect(await exists('rosa@example.test')).toBe(true);
    expect(await exists('sam@example.test')).toBe(true);
  });

  test('frees the email and the username: they can register again', async () => {
    await register('tess');
    await age('tess@example.test', 25);
    expect((await register('tess2', { email: 'tess@example.test' })).statusCode).toBe(202);
    expect(await mailsTo('tess@example.test')).toHaveLength(1); // squatted: no mail

    await app.get(UnconfirmedAccountsPurge).purge();
    expect((await register('tess')).statusCode).toBe(202);
    expect(await mailsTo('tess@example.test')).toHaveLength(2);
    expect(
      (await post('/api/auth/confirm', { token: await tokenFor('tess@example.test') })).statusCode,
    ).toBe(204);
    expect(await loginStatus('tess')).toBe(200);
  });
});

describe('logs', () => {
  // Runs last: every flow above has logged by now.
  test('never contain a password, a confirmation token or a link', () => {
    expect(secrets.size).toBeGreaterThan(3);
    const output = logged.join('');
    expect(output).toContain('Confirmation mail sent');
    for (const secret of [...secrets, '/confirm?token=']) expect(output).not.toContain(secret);
  });
});
