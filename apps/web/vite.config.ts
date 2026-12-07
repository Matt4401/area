import { webPreset } from '@area/vitest-config/web';
import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig, mergeConfig } from 'vitest/config';

export default mergeConfig(
  webPreset,
  defineConfig({
    plugins: [vue(), tailwindcss()],
    test: { setupFiles: ['./src/test-setup.ts'] },
  }),
);
