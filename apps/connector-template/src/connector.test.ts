import { afterEach, expect, test, vi } from 'vitest';
import { createConnectorApp } from '@area/connector-kit';
import { connectorManifest, healthCheckResponse } from '@area/contracts';
import { connector } from './connector.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

test('the manifest is valid', () => {
  expect(() => connectorManifest.parse(connector.manifest)).not.toThrow();
});

test('GET /health reports its database and broker down, without secrets', async () => {
  // Unreachable on purpose: the pool connects on the first query, the health check's.
  vi.stubEnv(
    'CONNECTOR_TEMPLATE_DATABASE_URL',
    'postgres://connector_template_runtime:s3cret@127.0.0.1:1/connector_template',
  );
  // Unreachable on purpose: the broker client connects in the background.
  vi.stubEnv('CONNECTOR_TEMPLATE_BROKER_URL', 'amqp://connector-template:s3cret@127.0.0.1:1/area');
  vi.stubEnv('LOG_LEVEL', 'error');
  const app = await createConnectorApp({ ...connector, config: { ignoreEnvFile: true } });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  const res = await app.inject({ method: 'GET', url: '/health' });
  expect(res.statusCode).toBe(503);
  const body = healthCheckResponse.parse(res.json());
  expect(body.status).toBe('error');
  expect(body.details['postgres.connector_template']?.status).toBe('down');
  expect(body.details.rabbitmq?.status).toBe('down');
  expect(res.body).not.toMatch(/s3cret|127\.0\.0\.1|connector_template_runtime/);

  await app.close();
});
