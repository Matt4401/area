import { afterEach, describe, expect, test, vi } from 'vitest';
import { EnvValidationError } from '@area/config';
import type { ConnectorManifest } from '@area/contracts';
import { dbEnv, getDbToken } from '@area/db';
import { z } from 'zod';
import { CONNECTOR_MANIFEST, type ConnectorOptions, createConnectorApp } from './bootstrap.ts';
import { connectorBaseEnv } from './env.ts';
import { migrateConnector } from './migrate.ts';

const manifest: ConnectorManifest = { schemaVersion: 1, name: 'demo', actions: [], reactions: [] };
const db = { name: 'connector_demo', envPrefix: 'CONNECTOR_DEMO' } as const;
const options: ConnectorOptions = {
  manifest,
  db,
  env: connectorBaseEnv.extend({ ...dbEnv('CONNECTOR_DEMO'), DEMO_KEY: z.string().default('k') }),
  config: { ignoreEnvFile: true },
};
// No PostgreSQL here: the pool connects on the first query, not at boot.
const url = 'postgres://connector_demo_runtime:pw@localhost:5432/connector_demo';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('createConnectorApp', () => {
  test('serves GET /health, registers its database and exposes the manifest', async () => {
    vi.stubEnv('CONNECTOR_DEMO_DATABASE_URL', url);
    vi.stubEnv('LOG_LEVEL', 'error');
    const app = await createConnectorApp(options);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    expect(app.get(CONNECTOR_MANIFEST)).toEqual(manifest);
    expect(app.get(getDbToken('connector_demo'))).toBeDefined();

    await app.close();
  });

  test('refuses to start with an invalid manifest', async () => {
    vi.stubEnv('CONNECTOR_DEMO_DATABASE_URL', url);
    const bad = { ...manifest, name: '' };
    await expect(createConnectorApp({ ...options, manifest: bad })).rejects.toThrow(z.ZodError);
  });

  test('refuses to start without its database URL', async () => {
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
