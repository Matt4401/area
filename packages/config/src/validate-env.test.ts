import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { EnvValidationError, validateEnv } from './validate-env.ts';

const SECRET = 'not-long-enough-secret';

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.url(),
  JWT_SECRET: z.string().min(32),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  SWAGGER_ENABLED: z.stringbool().default(false),
});

const valid = {
  PORT: '8080',
  DATABASE_URL: 'postgres://core:core@db:5432/core',
  JWT_SECRET: 'x'.repeat(32),
  SWAGGER_ENABLED: 'true',
};

const problemsOf = (env: Record<string, unknown>) => {
  try {
    validateEnv(schema, env);
  } catch (error) {
    if (error instanceof EnvValidationError) return error;
  }
  throw new Error('expected an EnvValidationError');
};

describe('valid config', () => {
  test('returns converted values and applies defaults', () => {
    expect(validateEnv(schema, valid)).toEqual({
      PORT: 8080,
      DATABASE_URL: valid.DATABASE_URL,
      JWT_SECRET: valid.JWT_SECRET,
      LOG_LEVEL: 'info',
      SWAGGER_ENABLED: true,
    });
  });

  test('keeps only the keys the service declares', () => {
    const config = validateEnv(schema, { ...valid, OTHER_SERVICE_TOKEN: 'abc', PATH: '/bin' });
    expect(Object.keys(config)).not.toContain('OTHER_SERVICE_TOKEN');
    expect(Object.keys(config)).not.toContain('PATH');
  });

  test('treats an empty value as unset, so the default applies', () => {
    expect(validateEnv(schema, { ...valid, PORT: '' }).PORT).toBe(3000);
  });
});

describe('missing key', () => {
  test('names the missing key', () => {
    const error = problemsOf({ ...valid, DATABASE_URL: undefined });
    expect(error.problems).toEqual([{ key: 'DATABASE_URL', reason: 'missing' }]);
    expect(error.message).toContain('DATABASE_URL: missing');
  });

  test('reports an empty required value as missing', () => {
    expect(problemsOf({ ...valid, DATABASE_URL: '' }).problems).toEqual([
      { key: 'DATABASE_URL', reason: 'missing' },
    ]);
  });

  test('lists every problem at once', () => {
    const error = problemsOf({ PORT: 'eighty' });
    expect(error.problems.map((p) => p.key)).toEqual(['PORT', 'DATABASE_URL', 'JWT_SECRET']);
  });
});

describe('invalid value', () => {
  test('names the key and why, never the value', () => {
    const error = problemsOf({ ...valid, JWT_SECRET: SECRET, LOG_LEVEL: SECRET });
    expect(error.problems.map((p) => p.key)).toEqual(['JWT_SECRET', 'LOG_LEVEL']);
    expect(error.problems.every((p) => p.reason.startsWith('invalid ('))).toBe(true);
    expect(error.message).not.toContain(SECRET);
    expect(JSON.stringify(error)).not.toContain(SECRET);
  });

  test('redacts a value quoted by a custom message', () => {
    const quoting = z.object({
      API_KEY: z
        .string()
        .refine((v) => v.startsWith('sk_'), { error: (i) => `bad key ${String(i.input)}` }),
    });
    try {
      validateEnv(quoting, { API_KEY: SECRET });
      expect.unreachable();
    } catch (error) {
      expect(String(error)).toContain('API_KEY: invalid (bad key [redacted])');
      expect(String(error)).not.toContain(SECRET);
    }
  });
});
