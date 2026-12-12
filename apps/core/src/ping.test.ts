import 'reflect-metadata';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { healthResponse } from '@area/contracts';
import { createApp } from './create-app.ts';

const app = await createApp();
beforeAll(() => app.init().then(() => app.getHttpAdapter().getInstance().ready()));
afterAll(() => app.close());

test('GET /api/ping answers with the HealthResponse contract', async () => {
  const res = await app.inject({ method: 'GET', url: '/api/ping' });
  expect(res.statusCode).toBe(200);
  expect(healthResponse.parse(res.json())).toEqual({ status: 'ok' });
});

test('GET /api/health reports the broker it cannot reach as degraded', async () => {
  const res = await app.inject({ method: 'GET', url: '/api/health' });
  expect(res.statusCode).toBe(503);
  expect(healthResponse.parse(res.json())).toEqual({ status: 'degraded' });
});

test('the API lives under /api only', async () => {
  expect((await app.inject({ method: 'GET', url: '/ping' })).statusCode).toBe(404);
});
