import path from 'node:path';
import { ESLint } from 'eslint';
import { expect, test } from 'vitest';
import core from './core.js';

const lint = async (code) => {
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: core });
  const [r] = await eslint.lintText(code, {
    filePath: path.resolve('modules/users/users.service.ts'),
  });
  return r.messages.map((m) => m.ruleId);
};

test('forbids importing another module repository or schema', async () => {
  expect(await lint("import { R } from '../orders/orders.repository';")).toEqual([
    'no-restricted-imports',
  ]);
  expect(await lint("import { s } from '../orders/orders.schema';")).toEqual([
    'no-restricted-imports',
  ]);
  // How core really writes its imports.
  expect(await lint("import { R } from '../orders/orders.repository.ts';")).toEqual([
    'no-restricted-imports',
  ]);
});

test('allows importing another module service and own repository', async () => {
  expect(await lint("import { S } from '../orders/orders.service';")).toEqual([]);
  expect(await lint("import { R } from './users.repository';")).toEqual([]);
});

const lintAt = async (file, code) => {
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: core });
  const [r] = await eslint.lintText(code, { filePath: path.resolve(file) });
  return r.messages.map((m) => m.ruleId);
};

test.each(['modules/workflow/workflow.service.ts', 'create-app.ts'])(
  'forbids better-auth outside the identity module (%s)',
  async (file) => {
    expect(await lintAt(file, "import { betterAuth } from 'better-auth';")).toEqual([
      'no-restricted-imports',
    ]);
    expect(await lintAt(file, "import { jwt } from 'better-auth/plugins/jwt';")).toEqual([
      'no-restricted-imports',
    ]);
  },
);

test('allows better-auth inside the identity module, which keeps the module boundaries', async () => {
  const file = 'modules/identity/auth.ts';
  expect(await lintAt(file, "import { betterAuth } from 'better-auth';")).toEqual([]);
  expect(await lintAt(file, "import { s } from '../workflow/workflow.schema.ts';")).toEqual([
    'no-restricted-imports',
  ]);
});
