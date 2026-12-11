import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// SWC emits decorator metadata, which esbuild does not (Nest DI needs it).
export const nodePreset = defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' }, jsc: { target: 'es2022' } })],
  // Resolves package.json `imports` (e.g. #modules/*) to src, like tsc's customConditions.
  environments: {
    ssr: { resolve: { conditions: ['@area/source', 'module', 'node', 'development|production'] } },
  },
  test: { environment: 'node' },
});
