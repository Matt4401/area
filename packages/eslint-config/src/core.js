// ADR-0006: a core module never imports another module's repository or schema.
// shortcut: relies on the *.repository / *.schema file naming and relative imports; also
// flags `../sub/x.repository` inside the same module. Upgrade to eslint-plugin-boundaries if that bites.
export default [
  {
    files: ['**/modules/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../*/**/*.repository', '../*/**/*.schema'],
              message: "Do not import another module's repository or schema; call its service.",
            },
          ],
        },
      ],
    },
  },
];
