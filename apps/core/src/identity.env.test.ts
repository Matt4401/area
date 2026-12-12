import 'reflect-metadata';
import { afterEach, expect, test, vi } from 'vitest';
import { EnvValidationError } from '@area/config';
import { createApp } from './create-app.ts';

afterEach(() => vi.unstubAllEnvs());

const startupError = () =>
  createApp().then(
    () => {
      throw new Error('core started');
    },
    (e: unknown) => e as EnvValidationError,
  );

test.each(['BETTER_AUTH_SECRET', 'BETTER_AUTH_URL', 'WEB_ORIGIN', 'SMTP_HOST', 'MAIL_FROM'])(
  'core refuses to start without %s',
  async (key) => {
    vi.stubEnv(key, '');
    const error = await startupError();
    expect(error).toBeInstanceOf(EnvValidationError);
    expect(error.problems).toEqual([{ key, reason: 'missing' }]);
  },
);

test('core refuses a BETTER_AUTH_SECRET under 32 characters, without echoing it', async () => {
  const weak = 'short-but-secret-value';
  vi.stubEnv('BETTER_AUTH_SECRET', weak);
  const error = await startupError();
  expect(error).toBeInstanceOf(EnvValidationError);
  expect(error.problems).toEqual([
    { key: 'BETTER_AUTH_SECRET', reason: expect.stringMatching(/^invalid/) },
  ]);
  expect(error.message).not.toContain(weak);
});

test('core refuses half a Google configuration', async () => {
  vi.stubEnv('GOOGLE_CLIENT_ID', 'only-the-id.apps.googleusercontent.com');
  const error = await startupError();
  expect(error).toBeInstanceOf(EnvValidationError);
  expect(error.problems).toEqual([{ key: 'GOOGLE_CLIENT_SECRET', reason: 'missing' }]);
});

test('core refuses an SMTP login without its password, without echoing the user', async () => {
  vi.stubEnv('SMTP_USER', 'smtp-login@example.test');
  const error = await startupError();
  expect(error).toBeInstanceOf(EnvValidationError);
  expect(error.problems).toEqual([{ key: 'SMTP_PASSWORD', reason: 'missing' }]);
  expect(error.message).not.toContain('smtp-login');
});

test('core refuses an SMTP_SECURE that is not a boolean', async () => {
  vi.stubEnv('SMTP_SECURE', 'maybe');
  const error = await startupError();
  expect(error).toBeInstanceOf(EnvValidationError);
  expect(error.problems).toEqual([
    { key: 'SMTP_SECURE', reason: expect.stringMatching(/^invalid/) },
  ]);
});
