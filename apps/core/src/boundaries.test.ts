import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { expect, test } from 'vitest';

// ADR-0006 / ADR-0019: runs core's real ESLint config on a file of the identity module.
const eslint = new ESLint({ cwd: fileURLToPath(new URL('..', import.meta.url)) });
const file = fileURLToPath(new URL('./modules/identity/identity.service.ts', import.meta.url));

const lint = async (code: string) => {
  const [result] = await eslint.lintText(code, { filePath: file });
  return result?.messages.map((m) => m.ruleId) ?? [];
};

test.each(['repository', 'schema'])(
  'lint fails when identity imports the %s of another module',
  async (kind) => {
    expect(
      await lint(`import { x } from '#modules/credentials/credentials.${kind}.ts';\nvoid x;\n`),
    ).toEqual(['no-restricted-imports']);
  },
);

test('lint allows another module service and the own schema, rejects ../', async () => {
  expect(
    await lint(`import { x } from '#modules/credentials/credentials.service.ts';\nvoid x;\n`),
  ).toEqual([]);
  expect(
    await lint(`import { x } from '#modules/identity/identity.schema.ts';\nvoid x;\n`),
  ).toEqual([]);
  expect(
    await lint(`import { x } from '../credentials/credentials.service.ts';\nvoid x;\n`),
  ).toEqual(['no-restricted-imports']);
});
