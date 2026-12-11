// ADR-0006: a core module never imports another module's repository or schema.
// shortcut: relies on the *.repository / *.schema file naming and relative imports; also
// flags `../sub/x.repository` inside the same module. Upgrade to eslint-plugin-boundaries if that bites.
const moduleBoundaries = {
  // core imports with the .ts extension (allowImportingTsExtensions): match both spellings.
  group: [
    '../*/**/*.repository',
    '../*/**/*.repository.ts',
    '../*/**/*.schema',
    '../*/**/*.schema.ts',
  ],
  message: "Do not import another module's repository or schema; call its service.",
};

// Authentication ADR: only the identity module talks to Better Auth, so it can be extracted
// into its own service. Everything else gets the current user from @area/auth-kit.
const betterAuthOutsideIdentity = {
  group: ['better-auth', 'better-auth/*'],
  message: 'Only the identity module may import better-auth; use @area/auth-kit.',
};

// Flat config: a later block's `no-restricted-imports` replaces an earlier one, so each block
// lists every pattern that applies to its files.
export default [
  {
    files: ['**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [betterAuthOutsideIdentity] }] },
  },
  {
    files: ['**/modules/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [moduleBoundaries, betterAuthOutsideIdentity] },
      ],
    },
  },
  {
    files: ['**/modules/identity/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [moduleBoundaries] }] },
  },
];
