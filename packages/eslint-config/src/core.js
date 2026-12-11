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
    ],
  ),
  // Later blocks win: one per module, generated from the directory listing.
  ...readdirSync(modulesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map(({ name }) => block([`**/modules/${name}/**/*.ts`], [parent, forbidden(name)])),
];
