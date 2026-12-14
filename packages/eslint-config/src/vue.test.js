import path from 'node:path';
import { ESLint } from 'eslint';
import { expect, test } from 'vitest';
import vue from './vue.js';

// Lints a component as if it lived in an app's src/ folder.
const lint = async (code, file = 'src/TokenThing.vue') => {
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: vue });
  const [r] = await eslint.lintText(code, { filePath: path.resolve(file) });
  return r.messages.map((m) => m.ruleId);
};
const tpl = (body) => `<template>${body}</template>\n`;

test('rejects Tailwind palette and arbitrary colour classes', async () => {
  for (const cls of [
    'bg-red-500',
    'hover:text-white',
    'border-gray-200/50',
    'bg-[#fff]',
    'text-[rgb(0,0,0)]',
  ]) {
    expect(await lint(tpl(`<p class="${cls}">x</p>`)), cls).toContain('vue/no-restricted-class');
  }
});

test('allows design-token classes', async () => {
  const classes = 'bg-primary text-on-surface border-outline-variant rounded-large text-body-large';
  expect(await lint(tpl(`<p class="${classes}">x</p>`))).toEqual([]);
});

test('rejects v-html, static inline styles and raw hex values', async () => {
  expect(await lint(tpl('<p v-html="x"></p>'))).toContain('vue/no-v-html');
  expect(await lint(tpl('<p style="color: red">x</p>'))).toContain('vue/no-static-inline-styles');
  expect(await lint("const c = '#ff0000';\n", 'src/colors.ts')).toContain('no-restricted-syntax');
});

test('rejects reka-ui outside packages/ui', async () => {
  expect(await lint("import { DialogRoot } from 'reka-ui';\n", 'src/x.ts')).toContain(
    'no-restricted-imports',
  );
});
