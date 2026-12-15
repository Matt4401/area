import { afterEach, describe, expect, test, vi } from 'vitest';
import { EnvValidationError } from '@area/config';
import type { ConnectorManifest } from '@area/contracts';
import { dbEnv, getDbToken } from '@area/db';
import { z } from 'zod';
import { type ConnectorOptions, createConnectorApp } from './bootstrap.ts';
import { CONNECTOR_MANIFEST } from './manifest.token.ts';
import { connectorBaseEnv } from './env.ts';
import { migrateConnector } from './migrate.ts';
import { Heartbeat } from './heartbeat.ts';
import { TokenClient } from './token.client.ts';
import { MessagingClient } from '@area/messaging';

const manifest: ConnectorManifest = {
  schemaVersion: 1,
  name: 'demo',
  version: '0.1.0',
  displayName: { en: 'Demo' },
  description: { en: 'A demo service' },
  color: '#000000',
  auth: { type: 'none' },
  actions: [],
  reactions: [],
};
const db = { name: 'connector_demo', envPrefix: 'CONNECTOR_DEMO' } as const;
const options: ConnectorOptions = {
  manifest,
  db,
  env: connectorBaseEnv.extend({ ...dbEnv('CONNECTOR_DEMO'), DEMO_KEY: z.string().default('k') }),
  config: { ignoreEnvFile: true },
};
// No PostgreSQL here: the pool connects on the first query, not at boot.
const url = 'postgres://connector_demo_runtime:pw@127.0.0.1:1/connector_demo';
// Unreachable on purpose: the broker client connects in the background.
const brokerUrl = 'amqp://connector-demo:pw@127.0.0.1:1/area';

const stubRuntimeEnv = () => {
  vi.stubEnv('CONNECTOR_DEMO_DATABASE_URL', url);
  vi.stubEnv('CONNECTOR_DEMO_BROKER_URL', brokerUrl);
  vi.stubEnv('LOG_LEVEL', 'error');
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('createConnectorApp', () => {
  test('serves GET /health, registers its database, broker client and manifest', async () => {
    stubRuntimeEnv();
    const app = await createConnectorApp(options);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    // No PostgreSQL and no RabbitMQ here: the health probe says so, one line each.
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({
      status: 'error',
      error: {
        'postgres.connector_demo': { status: 'down', message: 'unreachable' },
        rabbitmq: { status: 'down', message: 'disconnected' },
      },
    });
    expect(app.get(CONNECTOR_MANIFEST)).toEqual(manifest);
    expect(app.get(getDbToken('connector_demo'))).toBeDefined();
    expect(app.get(MessagingClient).isConnected()).toBe(false);
    expect(app.get(TokenClient)).toBeDefined();

    await app.close();
  });

  test('publishes a heartbeat with its name and version, and survives a broker outage', async () => {
    stubRuntimeEnv();
    vi.stubEnv('HEARTBEAT_INTERVAL_MS', '5000');
    const app = await createConnectorApp(options);
    await app.init();
    const publish = vi.spyOn(app.get(MessagingClient), 'publish').mockResolvedValue();

    await app.get(Heartbeat).beat();
    expect(publish).toHaveBeenCalledWith(
      'core.catalog',
      expect.objectContaining({
        type: 'connector.heartbeat',
        version: 1,
        payload: { name: 'demo', version: '0.1.0' },
      }),
    );

    publish.mockRejectedValue(new Error('broker down'));
    await expect(app.get(Heartbeat).beat()).resolves.toBeUndefined();
    await app.close();
  });

  test('refuses a heartbeat interval under one second', async () => {
    stubRuntimeEnv();
    vi.stubEnv('HEARTBEAT_INTERVAL_MS', '10');
    await expect(createConnectorApp(options)).rejects.toThrow(EnvValidationError);
  });

  test('refuses to start without its broker URL', async () => {
    stubRuntimeEnv();
    vi.stubEnv('CONNECTOR_DEMO_BROKER_URL', undefined);
    await expect(createConnectorApp(options)).rejects.toThrow(EnvValidationError);
  });

  test('refuses to start with an invalid manifest', async () => {
    stubRuntimeEnv();
    const bad = { ...manifest, name: '' };
    await expect(createConnectorApp({ ...options, manifest: bad })).rejects.toThrow(z.ZodError);
  });

  test('refuses to start without its database URL', async () => {
    stubRuntimeEnv();
    vi.stubEnv('CONNECTOR_DEMO_DATABASE_URL', undefined);
    await expect(createConnectorApp(options)).rejects.toThrow(EnvValidationError);
  });
});

describe('migrateConnector', () => {
  test('refuses to run without the owner URL, and never reads the runtime one', async () => {
    const env = { CONNECTOR_DEMO_DATABASE_URL: url };
    await expect(
      migrateConnector({ db, migrationsFolder: '/nowhere', env, log: () => {} }),
    ).rejects.toThrow('CONNECTOR_DEMO_MIGRATION_DATABASE_URL: missing');
  });
});
