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

test('GitHub connects through a GitHub App: OAuth2 on github.com, no scopes', () => {
  const { auth } = connectorManifest.parse(connector.manifest);
  expect(auth).toMatchObject({ type: 'oauth2', scopes: [] });
  expect(new URL('authorizationUrl' in auth ? auth.authorizationUrl : '').hostname).toBe(
    'github.com',
  );
});

test('GET /health reports its database and broker down, without secrets', async () => {
  // Unreachable on purpose: the pool connects on the first query, the health check's.
  vi.stubEnv(
    'CONNECTOR_GITHUB_DATABASE_URL',
    'postgres://connector_github_runtime:s3cret@127.0.0.1:1/connector_github',
  );
  // Unreachable on purpose: the broker client connects in the background.
  vi.stubEnv('CONNECTOR_GITHUB_BROKER_URL', 'amqp://connector-github:s3cret@127.0.0.1:1/area');
  vi.stubEnv('LOG_LEVEL', 'error');
  const app = await createConnectorApp({ ...connector, config: { ignoreEnvFile: true } });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  const res = await app.inject({ method: 'GET', url: '/health' });
  expect(res.statusCode).toBe(503);
  const body = healthCheckResponse.parse(res.json());
  expect(body.status).toBe('error');
  expect(body.details['postgres.connector_github']?.status).toBe('down');
  expect(body.details.rabbitmq?.status).toBe('down');
  expect(res.body).not.toMatch(/s3cret|127\.0\.0\.1|connector_github_runtime/);

  await app.close();
});
