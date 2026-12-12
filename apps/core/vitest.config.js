import { fileURLToPath } from 'node:url';
import { nodePreset } from '@area/vitest-config/node';
import { mergeConfig } from 'vitest/config';

// Workspace packages run from dist at runtime; tests read their src, so `pnpm test`
// works on a clean checkout without building them first.
const src = (pkg) => fileURLToPath(new URL(`../../packages/${pkg}/src/index.ts`, import.meta.url));

// Unreachable on purpose: the pool connects lazily, so tests that do not query never need
// PostgreSQL. The integration test overrides these with a real container.
const databaseUrls = Object.fromEntries(
  ['IDENTITY', 'CREDENTIALS', 'WORKFLOW', 'ENGINE'].map((prefix) => [
    `${prefix}_DATABASE_URL`,
    `postgres://${prefix.toLowerCase()}_runtime:unused@127.0.0.1:1/${prefix.toLowerCase()}`,
  ]),
);

// Identity keys required by coreEnv. Obviously fake values; never reuse them anywhere.
const identity = {
  BETTER_AUTH_SECRET: 'test-only-secret-test-only-secret-0123',
  BETTER_AUTH_URL: 'http://localhost',
  WEB_ORIGIN: 'http://localhost',
};

export default mergeConfig(nodePreset, {
  resolve: {
    alias: {
      '@area/auth-kit': src('auth-kit'),
      '@area/config': src('config'),
      '@area/contracts': src('contracts'),
      '@area/db': src('db'),
    },
  },
  test: { env: { ...databaseUrls, ...identity }, hookTimeout: 120_000, testTimeout: 30_000 },
});
