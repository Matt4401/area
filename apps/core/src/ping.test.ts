import 'reflect-metadata';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { healthCheckResponse, healthResponse } from '@area/contracts';
import { createApp } from './create-app.ts';

const app = await createApp();
beforeAll(() => app.init().then(() => app.getHttpAdapter().getInstance().ready()));
afterAll(() => app.close());

test('GET /api/ping answers with the HealthResponse contract', async () => {
  const res = await app.inject({ method: 'GET', url: '/api/ping' });
  expect(res.statusCode).toBe(200);
  expect(healthResponse.parse(res.json())).toEqual({ status: 'ok' });
});

// SYS-HEALTH. The test env points every database and the broker at 127.0.0.1:1.
test('GET /api/health reports each dependency, fails without PostgreSQL and RabbitMQ', async () => {
  const start = performance.now();
  const res = await app.inject({ method: 'GET', url: '/api/health' });
  expect(performance.now() - start).toBeLessThan(1000);
  expect(res.statusCode).toBe(503);
  expect(res.headers['cache-control']).toBe('no-store');
  const body = healthCheckResponse.parse(res.json());
  expect(body.status).toBe('error');
  expect(Object.keys(body.error ?? {}).sort()).toEqual([
    'postgres.catalog',
    'postgres.credentials',
    'postgres.engine',
    'postgres.identity',
    'postgres.scheduler',
    'postgres.workflow',
    'rabbitmq',
  ]);
  expect(body.info).toMatchObject({
    scheduler: { status: 'up' },
    google: { status: 'up', configured: false },
  });
  // No connection string, host, role or password: only fixed words.
  expect(res.body).not.toMatch(/unused|127\.0\.0\.1|_runtime|amqp|postgres:\/\//);
});

test('the API lives under /api only', async () => {
  expect((await app.inject({ method: 'GET', url: '/ping' })).statusCode).toBe(404);
});
