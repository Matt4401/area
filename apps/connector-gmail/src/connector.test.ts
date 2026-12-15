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

test('Google is asked for offline access and the two Gmail scopes only', () => {
  expect(connector.manifest.auth).toMatchObject({
    type: 'oauth2',
    scopes: [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.send',
    ],
    authorizationParams: { access_type: 'offline', prompt: 'consent' },
  });
});

test('GET /health reports its database and broker down, without secrets', async () => {
  // Unreachable on purpose: the pool connects on the first query, the health check's.
  vi.stubEnv(
    'CONNECTOR_GMAIL_DATABASE_URL',
    'postgres://connector_gmail_runtime:s3cret@127.0.0.1:1/connector_gmail',
  );
  // Unreachable on purpose: the broker client connects in the background.
  vi.stubEnv('CONNECTOR_GMAIL_BROKER_URL', 'amqp://connector-gmail:s3cret@127.0.0.1:1/area');
  vi.stubEnv('LOG_LEVEL', 'error');
  const app = await createConnectorApp({ ...connector, config: { ignoreEnvFile: true } });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  const res = await app.inject({ method: 'GET', url: '/health' });
  expect(res.statusCode).toBe(503);
  const body = healthCheckResponse.parse(res.json());
  expect(body.status).toBe('error');
  expect(body.details['postgres.connector_gmail']?.status).toBe('down');
  expect(body.details.rabbitmq?.status).toBe('down');
  expect(res.body).not.toMatch(/s3cret|127\.0\.0\.1|connector_gmail_runtime/);

  await app.close();
});
