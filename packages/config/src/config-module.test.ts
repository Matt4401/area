import 'reflect-metadata';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NestFactory } from '@nestjs/core';
import { afterEach, describe, expect, expectTypeOf, test, vi } from 'vitest';
import { z } from 'zod';
import {
  ConfigService,
  createConfigModule,
  EnvValidationError,
  type TypedConfigService,
} from './index.ts';

const schema = z.object({
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.url(),
});

const boot = async () =>
  NestFactory.createApplicationContext(await createConfigModule(schema, { ignoreEnvFile: true }), {
    logger: false,
    abortOnError: false,
  });

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('createConfigModule', () => {
  test('injects typed, converted values', async () => {
    vi.stubEnv('PORT', '8080');
    vi.stubEnv('DATABASE_URL', 'postgres://core@db/core');
    const app = await boot();
    const config: TypedConfigService<typeof schema> = app.get(ConfigService);

    const port = config.get('PORT', { infer: true });
    expect(port).toBe(8080);
    expectTypeOf(port).toEqualTypeOf<number>();
    expectTypeOf(config.get('DATABASE_URL', { infer: true })).toEqualTypeOf<string>();
    // @ts-expect-error: the key is not declared by the schema
    config.get('DATABSE_URL', { infer: true });
    // @ts-expect-error: PORT is a number, not a string
    const wrong: string = config.get('PORT', { infer: true });
    void wrong;

    await app.close();
  });

  test('refuses to start when a required key is missing', async () => {
    vi.stubEnv('DATABASE_URL', undefined);
    await expect(boot()).rejects.toThrow(EnvValidationError);
    await expect(boot()).rejects.toThrow('DATABASE_URL: missing');
  });
});

// The real thing: a process booting with a bad environment exits non-zero,
// names the keys, and prints no value.
test('a service started with a bad environment exits non-zero without leaking values', () => {
  const secret = 'super-secret-not-a-url';
  const entry = new URL('./index.ts', import.meta.url).href;
  // Same shape as an app's main.ts, with Nest's default bootstrap options.
  const script = `
    import 'reflect-metadata';
    import { Module } from '@nestjs/common';
    import { NestFactory } from '@nestjs/core';
    import { z } from 'zod';
    import { createConfigModule } from ${JSON.stringify(entry)};
    const schema = z.object({ DATABASE_URL: z.url(), JWT_SECRET: z.string().min(32) });
    class AppModule {}
    Module({ imports: [createConfigModule(schema, { ignoreEnvFile: true })] })(AppModule);
    const app = await NestFactory.createApplicationContext(AppModule);
    await app.close();
  `;
  const child = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { PATH: process.env.PATH, DATABASE_URL: secret },
    encoding: 'utf8',
  });

  expect(child.status).not.toBe(0);
  expect(child.stderr).toContain('DATABASE_URL: invalid');
  expect(child.stderr).toContain('JWT_SECRET: missing');
  expect(child.stdout + child.stderr).not.toContain(secret);
});
