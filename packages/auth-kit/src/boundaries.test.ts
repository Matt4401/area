import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { expect, test } from 'vitest';

// ADR-0019: auth-kit must not know how identity authenticates, or extracting identity would
// drag Better Auth and core into every service.
const root = fileURLToPath(new URL('..', import.meta.url));
const eslint = new ESLint({ cwd: root });
const file = fileURLToPath(new URL('./auth.guard.ts', import.meta.url));

const lint = async (code: string) => {
  const [result] = await eslint.lintText(code, { filePath: file });
  return result?.messages.map((m) => m.ruleId) ?? [];
};

test('package.json depends on neither Better Auth nor core', () => {
  const pkg = JSON.parse(readFileSync(`${root}/package.json`, 'utf8')) as Record<
    string,
    Record<string, string> | undefined
  >;
  const deps = Object.keys({
    ...pkg.dependencies,
    ...pkg.devDependencies,
    ...pkg.peerDependencies,
  });
  expect(deps.filter((d) => /better-auth|^@area\/core$|^core$/.test(d))).toEqual([]);
});

test.each([
  "import { betterAuth } from 'better-auth';",
  "import { bearer } from 'better-auth/plugins/bearer';",
  "import { x } from '@better-auth/core';",
  "import { x } from '../../../apps/core/src/modules/identity/auth.ts';",
])('lint refuses %s', async (statement) => {
  expect(await lint(`${statement}\nvoid x;\n`)).toContain('no-restricted-imports');
});

test('lint allows Nest', async () => {
  expect(await lint("import { Injectable } from '@nestjs/common';\nvoid Injectable;\n")).toEqual(
    [],
  );
});
