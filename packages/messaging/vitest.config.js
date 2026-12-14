import { nodePreset } from '@area/vitest-config/node';
import { mergeConfig } from 'vitest/config';

// Integration tests start RabbitMQ and broker-bootstrap containers: pulling the image takes time.
export default mergeConfig(nodePreset, {
  test: { globalSetup: ['test/global-setup.ts'], hookTimeout: 120_000, testTimeout: 30_000 },
});
