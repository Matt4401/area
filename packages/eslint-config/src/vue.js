import { defineConfig } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import pluginVue from 'eslint-plugin-vue';
import pluginVueA11y from 'eslint-plugin-vuejs-accessibility';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import base from './base.js';

// ADR-0015 guard rails. Colours come only from the design tokens, text stays escaped,
// and only packages/ui talks to reka-ui (it turns `no-restricted-imports` off for itself).
const PALETTE =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white';
const COLOR_UTILITY =
  'bg|text|border(?:-[trblxyse])?|ring|ring-offset|outline|fill|stroke|from|via|to|divide|placeholder|caret|accent|decoration|shadow';
export const designSystemRules = {
  'vue/no-v-html': 'error',
  'vue/no-static-inline-styles': ['error', { allowBinding: true }],
  'vue/no-restricted-class': [
    'error',
    // Tailwind palette colours (bg-red-500, hover:text-white/80): use a colour role instead.
    `/^(?:[\\w-]+:)*-?(?:${COLOR_UTILITY})-(?:${PALETTE})(?:-\\d+)?(?:\\/\\d+)?$/`,
    // Arbitrary colour values (bg-[#fff], text-[rgb(0,0,0)]).
    '/\\[(?:#|rgba?\\(|hsla?\\(|oklch\\(|oklab\\(|color\\()/',
  ],
  'no-restricted-syntax': [
    'error',
    {
      selector: 'Literal[value=/^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/]',
      message: 'Raw colour value: use a design token (ADR-0015).',
    },
  ],
  'no-restricted-imports': [
    'error',
    {
      paths: [{ name: 'reka-ui', message: 'Import components from @area/ui (ADR-0015).' }],
      patterns: [{ group: ['reka-ui/*'], message: 'Import components from @area/ui (ADR-0015).' }],
    },
  ],
};

export default defineConfig([
  base,
  pluginVue.configs['flat/recommended'],
  pluginVueA11y.configs['flat/recommended'],
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
  },
  {
    files: ['src/**/*.{ts,vue}'],
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      // A label is valid when it wraps its control or points to it with `for`; requiring both is stricter than WCAG.
      'vuejs-accessibility/label-has-for': ['error', { required: { some: ['nesting', 'id'] } }],
      ...designSystemRules,
    },
  },
  // Last, so it turns off the formatting rules the Vue presets just re-enabled.
  prettier,
]);
