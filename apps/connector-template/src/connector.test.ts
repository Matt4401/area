import { afterEach, expect, test, vi } from 'vitest';
import { createConnectorApp } from '@area/connector-kit';
import { connectorManifest } from '@area/contracts';
import { connector } from './connector.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

test('the manifest is valid', () => {
  expect(() => connectorManifest.parse(connector.manifest)).not.toThrow();
});

test('GET /health answers degraded without the broker', async () => {
  // No PostgreSQL needed: the pool connects on the first query.
  vi.stubEnv(
    'CONNECTOR_TEMPLATE_DATABASE_URL',
    'postgres://connector_template_runtime:pw@localhost:5432/connector_template',
  );
  // Unreachable on purpose: the broker client connects in the background.
  vi.stubEnv('CONNECTOR_TEMPLATE_BROKER_URL', 'amqp://connector-template:pw@127.0.0.1:1/area');
  vi.stubEnv('LOG_LEVEL', 'error');
  const app = await createConnectorApp({ ...connector, config: { ignoreEnvFile: true } });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  const res = await app.inject({ method: 'GET', url: '/health' });
  expect(res.statusCode).toBe(503);
  expect(res.json()).toEqual({ status: 'degraded' });

  await app.close();
});
