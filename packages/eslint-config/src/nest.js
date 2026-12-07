import { defineConfig } from 'eslint/config';
import base from './base.js';

export default defineConfig([
  base,
  // Nest injects by emitted constructor metadata: a type-only import would erase the token.
  { rules: { '@typescript-eslint/consistent-type-imports': 'off' } },
]);
