import { afterEach, expect, test, vi } from 'vitest';
import { createConnectorApp } from '@area/connector-kit';
import { connectorManifest, healthCheckResponse } from '@area/contracts';
import { connector } from './connector.ts';
import { JobsConsumer } from './jobs.consumer.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

const stubEnv = () => {
  // Unreachable on purpose: the pool connects on the first query, the health check's.
  vi.stubEnv(
    'CONNECTOR_DISCORD_DATABASE_URL',
    'postgres://connector_discord_runtime:s3cret@127.0.0.1:1/connector_discord',
  );
  // Unreachable on purpose: the broker client connects in the background.
  vi.stubEnv('CONNECTOR_DISCORD_BROKER_URL', 'amqp://connector-discord:s3cret@127.0.0.1:1/area');
  vi.stubEnv('LOG_LEVEL', 'error');
};

test('the manifest is valid', () => {
  expect(() => connectorManifest.parse(connector.manifest)).not.toThrow();
});

test('GET /health reports its database and broker down, without secrets', async () => {
  stubEnv();
  vi.stubEnv('DISCORD_BOT_TOKEN', 'test-token');
  const app = await createConnectorApp({ ...connector, config: { ignoreEnvFile: true } });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  // Every Action of the manifest is wired to a poll function. (Pickers: the kit checks them.)
  const { triggers } = app.get(JobsConsumer, { strict: false }) as unknown as { triggers: object };
  expect(Object.keys(triggers).sort()).toEqual(connector.manifest.actions.map((a) => a.id).sort());

  const res = await app.inject({ method: 'GET', url: '/health' });
  expect(res.statusCode).toBe(503);
  const body = healthCheckResponse.parse(res.json());
  expect(body.status).toBe('error');
  expect(body.details['postgres.connector_discord']?.status).toBe('down');
  expect(body.details.rabbitmq?.status).toBe('down');
  expect(res.body).not.toMatch(/s3cret|127\.0\.0\.1|connector_discord_runtime|test-token/);

  await app.close();
});

test('refuses to start without DISCORD_BOT_TOKEN, without printing a token', async () => {
  stubEnv();
  vi.stubEnv('DISCORD_BOT_TOKEN', '');
  const err = await createConnectorApp({ ...connector, config: { ignoreEnvFile: true } }).catch(
    (e: unknown) => e,
  );
  expect(String((err as Error).message)).toContain('DISCORD_BOT_TOKEN');
});
