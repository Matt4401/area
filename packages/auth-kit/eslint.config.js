import nest from '@area/eslint-config/nest';
import { defineConfig } from 'eslint/config';

// auth-kit is what every module and extracted service depends on to know the current user,
// so it must not depend on how identity authenticates (ADR-0019): no Better Auth, no core.
export default defineConfig([
  nest,
  {
    files: ['**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['better-auth', 'better-auth/*', '@better-auth/*'],
              message: 'auth-kit never depends on Better Auth: adapters live in identity.',
            },
            {
              group: ['@area/core', '**/apps/core/**', '**/modules/identity/**'],
              message: 'auth-kit never depends on core or the identity module.',
            },
          ],
        },
      ],
    },
  },
]);
