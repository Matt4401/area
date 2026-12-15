import { expect, test } from 'vitest';
import { aboutJson, healthCheckResponse, healthResponse, messages } from './index.js';

test('bad payloads are rejected', () => {
  expect(healthResponse.safeParse({ status: 'down' }).success).toBe(false);
  expect(healthCheckResponse.safeParse({ status: 'ok' }).success).toBe(false);
  expect(
    healthCheckResponse.safeParse({ status: 'error', details: { db: { status: 'broken' } } })
      .success,
  ).toBe(false);
  expect(aboutJson.safeParse({ schemaVersion: 1, services: [] }).success).toBe(false);
});

test('every message pattern is <type>.v<version> of its envelope', () => {
  expect(Object.keys(messages).length).toBeGreaterThan(0);
  for (const [pattern, schema] of Object.entries(messages)) {
    const { type, version } = schema.shape;
    expect(pattern).toBe(`${type.value}.v${version.value}`);
  }
});
