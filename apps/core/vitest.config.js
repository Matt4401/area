import { fileURLToPath } from 'node:url';
import { nodePreset } from '@area/vitest-config/node';
import { mergeConfig } from 'vitest/config';

// Workspace packages run from dist at runtime; tests read their src, so `pnpm test`
// works on a clean checkout without building them first.
const src = (pkg) => fileURLToPath(new URL(`../../packages/${pkg}/src/index.ts`, import.meta.url));

// Unreachable on purpose: the pool connects lazily, so tests that do not query never need
// PostgreSQL. databases.db.test.ts (`pnpm test:db`) overrides these with a real container.
const databaseUrls = Object.fromEntries(
  ['IDENTITY', 'CREDENTIALS', 'WORKFLOW', 'CATALOG', 'SCHEDULER', 'ENGINE'].map((prefix) => [
    `${prefix}_DATABASE_URL`,
    `postgres://${prefix.toLowerCase()}_runtime:unused@127.0.0.1:1/${prefix.toLowerCase()}`,
  ]),
);

// Identity keys required by coreEnv. Obviously fake values; never reuse them anywhere.
const identity = {
  BETTER_AUTH_SECRET: 'test-only-secret-test-only-secret-0123',
  BETTER_AUTH_URL: 'http://localhost',
  WEB_ORIGIN: 'http://localhost',
  // Unreachable on purpose, like the databases: tests that send mail start a Mailpit container.
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '1',
  MAIL_FROM: 'AREA <no-reply@area.test>',
};

// The credentials key required by coreEnv: 32 bytes of obviously fake text, never reused.
const credentials = {
  CREDENTIALS_ENCRYPTION_KEYS: `1:${Buffer.from('test-only-credentials-key-000000').toString('base64')}`,
  PUBLIC_URL: 'http://localhost',
};

export default mergeConfig(nodePreset, {
  resolve: {
    alias: {
      '@area/auth-kit': src('auth-kit'),
      // Before '@area/db', which would otherwise capture '@area/db/health' and '/testing'.
      '@area/db/health': fileURLToPath(new URL('../../packages/db/src/health.ts', import.meta.url)),
      '@area/db/testing': fileURLToPath(
        new URL('../../packages/db/src/testing.ts', import.meta.url),
      ),
      '@area/config': src('config'),
      '@area/contracts': src('contracts'),
      '@area/db': src('db'),
      // Before @area/messaging, which would otherwise match it as a prefix.
      '@area/messaging/tables': fileURLToPath(
        new URL('../../packages/messaging/src/tables.ts', import.meta.url),
      ),
      '@area/messaging': src('messaging'),
    },
  },
  test: {
    // Unreachable too: the broker client connects in the background.
    env: {
      ...databaseUrls,
      CORE_BROKER_URL: 'amqp://core:unused@127.0.0.1:1/area',
      ...identity,
      ...credentials,
    },
    hookTimeout: 120_000,
    testTimeout: 30_000,
  },
});
