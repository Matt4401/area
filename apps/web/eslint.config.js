import { defineConfig } from 'eslint/config';
import pluginVueA11y from 'eslint-plugin-vuejs-accessibility';
import globals from 'globals';
import rootConfig from '../../eslint.config.js';

export default defineConfig([
  rootConfig,
  pluginVueA11y.configs['flat/recommended'],
  {
    files: ['src/**/*.{ts,vue}'],
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      // A label is valid when it wraps its control or points to it with `for`; requiring both is stricter than WCAG.
      'vuejs-accessibility/label-has-for': ['error', { required: { some: ['nesting', 'id'] } }],
    },
  },
]);
