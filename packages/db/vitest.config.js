import { nodePreset } from '@area/vitest-config/node';
import { mergeConfig } from 'vitest/config';

// Integration tests start a PostgreSQL container: pulling the image takes time.
export default mergeConfig(nodePreset, { test: { hookTimeout: 120_000, testTimeout: 30_000 } });
