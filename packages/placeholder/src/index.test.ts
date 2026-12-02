import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeholder } from './index.ts';

test('placeholder is exported', () => {
  assert.equal(placeholder, 'area');
});
