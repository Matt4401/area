import { webPreset } from '@area/vitest-config/web';
import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig, mergeConfig } from 'vitest/config';

// Library build: components only. Styles come from the app's Tailwind build,
// which scans dist/ through theme.css (see src/theme.css).
export default mergeConfig(
  webPreset,
  defineConfig({
    plugins: [vue(), tailwindcss()],
    build: {
      lib: { entry: 'src/index.ts', formats: ['es'], fileName: 'index' },
      rollupOptions: { external: ['vue', 'reka-ui', /^@fontsource/] },
      cssCodeSplit: false,
    },
    test: { setupFiles: ['./src/test-setup.ts'] },
  }),
);
