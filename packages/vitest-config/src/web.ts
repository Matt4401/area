import { defineConfig } from 'vitest/config';

export const webPreset = defineConfig({
  test: { environment: 'jsdom' },
});
