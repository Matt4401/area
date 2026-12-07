import { expect, test } from 'vitest';
import { type HealthResponse, healthResponse } from '@area/contracts';

test('web side parses a contract response', () => {
  const res: HealthResponse = { status: 'ok' };
  expect(healthResponse.parse(res)).toEqual(res);
});
