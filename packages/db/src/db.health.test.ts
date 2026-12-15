import { expect, test } from 'vitest';
import type { ModuleRef } from '@nestjs/core';
import { HealthIndicatorService } from '@nestjs/terminus';
import { DbHealthIndicator } from './db.health.ts';

// The real pool is checked against PostgreSQL in core's databases.db.test.ts.
const indicator = (execute: () => Promise<unknown>) =>
  new DbHealthIndicator(new HealthIndicatorService(), {
    get: () => ({ execute }),
  } as unknown as ModuleRef);

test('up when SELECT 1 answers, without the query result', async () => {
  const result = await indicator(async () => ({ rows: [{ '?column?': 1 }] })).pingCheck('notes');
  expect(result).toEqual({ 'postgres.notes': { status: 'up', responseTime: expect.any(Number) } });
});

test('down when the query fails, without the driver error', async () => {
  const result = await indicator(async () => {
    throw new Error('password authentication failed for user "notes_runtime"');
  }).pingCheck('notes');
  expect(result).toEqual({
    'postgres.notes': { status: 'down', message: 'unreachable', responseTime: expect.any(Number) },
  });
});

test('down after the timeout when PostgreSQL hangs', async () => {
  const start = performance.now();
  const result = await indicator(() => new Promise(() => {})).pingCheck('notes', '50ms');
  expect(result['postgres.notes']?.status).toBe('down');
  expect(performance.now() - start).toBeLessThan(500);
});
