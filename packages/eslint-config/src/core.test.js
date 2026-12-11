import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ESLint } from 'eslint';
import { expect, test } from 'vitest';
import { coreBoundaries } from './core.js';

const modules = mkdtempSync(path.join(tmpdir(), 'modules-'));
for (const m of ['users', 'orders', 'identity', 'workflow']) mkdirSync(path.join(modules, m));

const lint = async (code, file = 'modules/users/users.service.ts') => {
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: coreBoundaries(modules) });
  const [r] = await eslint.lintText(code, { filePath: path.resolve(file) });
  return r.messages.map((m) => m.ruleId);
};
const bad = ['no-restricted-imports'];

test('forbids another module repository or schema, through the alias', async () => {
  for (const kind of ['repository', 'schema']) {
    expect(await lint(`import { x } from '#modules/orders/orders.${kind}.ts';`)).toEqual(bad);
    expect(await lint(`import { x } from '#modules/orders/db/orders.${kind}.ts';`)).toEqual(bad);
  }
});

test('allows another module service and the own repository or schema', async () => {
  expect(await lint("import { S } from '#modules/orders/orders.service.ts';")).toEqual([]);
  expect(await lint("import { R } from '#modules/users/users.repository.ts';")).toEqual([]);
  expect(await lint("import { R } from './users.repository.ts';")).toEqual([]);
  expect(await lint("import { s } from '#modules/users/db/users.schema.ts';")).toEqual([]);
});

test('rejects any ../ import, in or out of a module', async () => {
  expect(await lint("import { x } from '../orders/orders.service.ts';")).toEqual(bad);
  expect(await lint("import { x } from '../users.schema.ts';", 'modules/users/db/x.ts')).toEqual(
    bad,
  );
});

test('files outside modules: no repository/schema, no ./modules, no ../', async () => {
  const root = 'app.module.ts';
  expect(await lint("import { x } from '#modules/users/users.repository.ts';", root)).toEqual(bad);
  expect(await lint("import { x } from './modules/users/users.service.ts';", root)).toEqual(bad);
  expect(await lint("import { x } from '#modules/users/users.module.ts';", root)).toEqual([]);
});

test.each(['modules/workflow/workflow.service.ts', 'create-app.ts'])(
  'forbids better-auth outside the identity module (%s)',
  async (file) => {
    expect(await lint("import { betterAuth } from 'better-auth';", file)).toEqual(bad);
    expect(await lint("import { jwt } from 'better-auth/plugins/jwt';", file)).toEqual(bad);
  },
);

test('allows better-auth inside the identity module, which keeps the module boundaries', async () => {
  const file = 'modules/identity/auth.ts';
  expect(await lint("import { betterAuth } from 'better-auth';", file)).toEqual([]);
  expect(await lint("import { s } from '#modules/workflow/workflow.schema.ts';", file)).toEqual(
    bad,
  );
});
