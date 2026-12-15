import { fileURLToPath } from 'node:url';
import { nodePreset } from '@area/vitest-config/node';
import { mergeConfig } from 'vitest/config';

// Workspace packages run from dist at runtime; tests read their src, so the suite runs on a
// clean checkout without building them first.
const pkg = (name) =>
  fileURLToPath(new URL(`../../packages/${name}/src/index.ts`, import.meta.url));

export default mergeConfig(nodePreset, {
  resolve: {
    alias: {
      '@area/config': pkg('config'),
      '@area/connector-kit': pkg('connector-kit'),
      '@area/contracts': pkg('contracts'),
      // Before '@area/db', which would otherwise capture '@area/db/health'.
      '@area/db/health': fileURLToPath(new URL('../../packages/db/src/health.ts', import.meta.url)),
      '@area/db': pkg('db'),
      // Before @area/messaging, which would otherwise match it as a prefix.
      '@area/messaging/tables': fileURLToPath(
        new URL('../../packages/messaging/src/tables.ts', import.meta.url),
      ),
      '@area/messaging': pkg('messaging'),
    },
  },
  test: {
    // Builds the broker-bootstrap image once, before the files start (same as packages/messaging).
    globalSetup: [
      fileURLToPath(new URL('../../packages/messaging/test/global-setup.ts', import.meta.url)),
    ],
    hookTimeout: 180_000,
    testTimeout: 60_000,
    // One stack per file; scenarios share it and use distinct runs.
    fileParallelism: false,
  },
});
