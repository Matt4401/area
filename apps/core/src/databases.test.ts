import 'reflect-metadata';
import { afterEach, expect, test, vi } from 'vitest';
import { EnvValidationError } from '@area/config';
import { createApp } from './create-app.ts';

afterEach(() => vi.unstubAllEnvs());

test.each(['IDENTITY', 'CREDENTIALS', 'WORKFLOW', 'CATALOG', 'SCHEDULER', 'ENGINE'])(
  'core refuses to start without %s_DATABASE_URL',
  async (prefix) => {
    vi.stubEnv(`${prefix}_DATABASE_URL`, '');
    const error = await createApp().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EnvValidationError);
    expect((error as EnvValidationError).problems).toEqual([
      { key: `${prefix}_DATABASE_URL`, reason: 'missing' },
    ]);
  },
);
