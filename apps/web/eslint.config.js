import { defineConfig } from 'eslint/config';
import globals from 'globals';
import rootConfig from '../../eslint.config.js';

export default defineConfig([
  rootConfig,
  {
    files: ['src/**/*.{ts,vue}'],
    languageOptions: { globals: { ...globals.browser } },
  },
]);
