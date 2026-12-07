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
