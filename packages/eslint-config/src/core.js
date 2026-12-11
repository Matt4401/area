import { readdirSync } from 'node:fs';

// ADR-0006 + ADR-0019: a core module never imports another module's repository or schema.
// Modules import each other through the `#modules/<name>/...` alias; `../` is banned everywhere.
const parent = { group: ['../**'], message: 'Use the #modules/<name>/... alias, not `../`.' };
const messageFor = "Do not import another module's repository or schema; call its service.";
// Matches `#modules/<other>/.../x.repository(.ts)` and `.schema`; `exclude` is the own module.
const forbidden = (exclude) => ({
  regex: `^#modules/${exclude ? `(?!${exclude}/)` : ''}[^/]+/.*\\.(repository|schema)(\\.ts|\\.js)?$`,
  message: messageFor,
});
// Authentication ADR: only the identity module talks to Better Auth, so it can be extracted
// into its own service. Everything else gets the current user from @area/auth-kit.
const betterAuth = {
  group: ['better-auth', 'better-auth/*'],
  message: 'Only the identity module may import better-auth; use @area/auth-kit.',
};
// Flat config: a later block's `no-restricted-imports` replaces an earlier one, so each block
// lists every pattern that applies to its files.
const block = (files, patterns) => ({
  files,
  rules: { 'no-restricted-imports': ['error', { patterns }] },
});

/** @param {string | URL} modulesDir directory holding one folder per core module */
export const coreBoundaries = (modulesDir) => [
  // Files outside any module (app.module, main, tests): no relative way into a module.
  block(
    ['**/*.ts'],
    [
      parent,
      { group: ['./modules/**'], message: 'Use the #modules/<name>/... alias.' },
      forbidden(),
      betterAuth,
    ],
  ),
  // Later blocks win: one per module, generated from the directory listing.
  ...readdirSync(modulesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map(({ name }) =>
      block(
        [`**/modules/${name}/**/*.ts`],
        name === 'identity' ? [parent, forbidden(name)] : [parent, forbidden(name), betterAuth],
      ),
    ),
];
