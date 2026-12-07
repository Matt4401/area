import { expect, test } from 'vitest';
import { placeholder } from './index.ts';

test('placeholder is exported', () => {
  expect(placeholder).toBe('area');
});
