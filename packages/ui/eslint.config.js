import vue from '@area/eslint-config/vue';
import { defineConfig } from 'eslint/config';

export default defineConfig([
  vue,
  // The one package allowed to import reka-ui: it wraps the primitives (ADR-0015).
  { files: ['src/**/*.{ts,vue}'], rules: { 'no-restricted-imports': 'off' } },
  { ignores: ['dist', 'dist-stories'] },
]);
