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

test('core refuses to start without CREDENTIALS_ENCRYPTION_KEYS', async () => {
  vi.stubEnv('CREDENTIALS_ENCRYPTION_KEYS', '');
  const error = await startupError();
  expect(error).toBeInstanceOf(EnvValidationError);
  expect(error.problems).toEqual([{ key: 'CREDENTIALS_ENCRYPTION_KEYS', reason: 'missing' }]);
});

test('core refuses a key that is not 32 bytes, without echoing it', async () => {
  const short = Buffer.from('sixteen-byte-key').toString('base64');
  vi.stubEnv('CREDENTIALS_ENCRYPTION_KEYS', `1:${short}`);
  const error = await startupError();
  expect(error).toBeInstanceOf(EnvValidationError);
  expect(error.problems).toEqual([
    {
      key: 'CREDENTIALS_ENCRYPTION_KEYS',
      reason: 'invalid (key version 1 is 16 bytes, not 32)',
    },
  ]);
  expect(error.message).not.toContain(short);
});
