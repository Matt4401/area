// The catalog module against a real PostgreSQL (Testcontainers) with its committed
// migrations: what it stores from the manifests connectors publish (ADR-0020).
import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import {
  aboutJson,
  type ConnectorManifest,
  type Message,
  UNAVAILABLE_AFTER_MS,
} from '@area/contracts';
import { runMigrations } from '@area/db';
import { MessageFailure } from '@area/messaging';
import type { RmqContext } from '@nestjs/microservices';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { CatalogConsumer } from '#modules/catalog/catalog.consumer.ts';
import { CatalogReader } from '#modules/catalog/catalog.reader.ts';
import { createApp } from './create-app.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
let pg: StartedPostgreSqlContainer;

beforeAll(async () => {
  pg = await new PostgreSqlContainer(IMAGE).start();
  vi.stubEnv('CATALOG_DATABASE_URL', pg.getConnectionUri());
  vi.stubEnv('CATALOG_MIGRATION_DATABASE_URL', pg.getConnectionUri());
  await runMigrations(
    [
      {
        name: 'catalog',
        envPrefix: 'CATALOG',
        migrationsFolder: fileURLToPath(
          new URL('./modules/catalog/db/migrations', import.meta.url),
        ),
      },
    ],
    { log: () => {} },
  );
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await pg?.stop();
});

const node = (id: string) => ({
  id,
  label: { en: id },
  description: { en: id },
  params: [],
  outputs: [{ key: 'title', type: 'string' as const, label: { en: 'Title' } }],
});

const manifest = (name: string, nodes: string[], version = '1.0.0'): ConnectorManifest => ({
  schemaVersion: 1,
  name,
  version,
  displayName: { en: name },
  description: { en: `The ${name} service` },
  color: '#123456',
  auth: { type: 'none' },
  actions: nodes.map((n) => node(`${name}.${n}`)),
  reactions: [],
});

const message = (payload: ConnectorManifest, occurredAt = new Date()): Message<'manifest.v1'> => ({
  id: crypto.randomUUID(),
  type: 'manifest',
  version: 1,
  occurredAt: occurredAt.toISOString(),
  payload,
});

/** What RabbitMQ hands the handler: the user-id it verified. */
const from = (userId?: string) =>
  ({ getMessage: () => ({ properties: { userId, headers: {} } }) }) as unknown as RmqContext;

async function withApp<T>(
  run: (
    consumer: CatalogConsumer,
    reader: CatalogReader,
    app: NestFastifyApplication,
  ) => Promise<T>,
) {
  const app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  try {
    return await run(app.get(CatalogConsumer), app.get(CatalogReader), app);
  } finally {
    await app.close();
  }
}

test('a manifest from its connector is stored and readable, and survives a restart', async () => {
  await withApp(async (consumer, reader) => {
    await consumer.onManifest(message(manifest('demo', ['opened'])), from('connector-demo'));
    const [service] = await reader.services();
    expect(service).toMatchObject({ manifest: { name: 'demo' }, available: true });
    expect(await reader.node('demo.opened')).toMatchObject({
      kind: 'action',
      service: 'demo',
      node: { id: 'demo.opened' },
    });
    expect(await reader.node('demo.missing')).toBeUndefined();
    expect(await reader.node('nobody.opened')).toBeUndefined();
  });

  // A new core process: the catalogue is still there, without the connector republishing.
  await withApp(async (_, reader) => {
    expect((await reader.services()).map((s) => s.manifest.name)).toContain('demo');
  });
});

test('a manifest from another broker user is refused and not stored', async () => {
  await withApp(async (consumer, reader) => {
    for (const publisher of ['connector-github', 'core', undefined]) {
      const error = await consumer
        .onManifest(message(manifest('spoofed', ['x'])), from(publisher))
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(MessageFailure);
      expect(error).toMatchObject({ code: 'forbidden_publisher', retryable: false });
    }
    expect(await reader.node('spoofed.x')).toBeUndefined();
  });
});

test('a new manifest replaces the old one; an older one arriving late is ignored', async () => {
  await withApp(async (consumer, reader) => {
    const t0 = new Date('2026-12-13T10:00:00Z');
    const t1 = new Date('2026-12-13T10:05:00Z');
    const ctx = from('connector-chat');
    await consumer.onManifest(message(manifest('chat', ['a', 'b'], '1.0.0'), t0), ctx);
    await consumer.onManifest(message(manifest('chat', ['a'], '1.1.0'), t1), ctx);
    expect(await reader.node('chat.b')).toBeUndefined();

    await consumer.onManifest(message(manifest('chat', ['a', 'b'], '1.0.0'), t0), ctx);
    const chat = (await reader.services()).find((s) => s.manifest.name === 'chat');
    expect(chat?.manifest.version).toBe('1.1.0');
    expect(await reader.node('chat.b')).toBeUndefined();
  });
});

test('the same message delivered twice is stored once', async () => {
  await withApp(async (consumer, reader) => {
    const ctx = from('connector-twice');
    const first = message(manifest('twice', ['a'], '1.0.0'));
    await consumer.onManifest(first, ctx);
    await consumer.onManifest(message(manifest('twice', ['a'], '2.0.0')), ctx);
    // Redelivered after a newer one: skipped by the inbox, not even compared.
    await consumer.onManifest(first, ctx);
    const twice = (await reader.services()).find((s) => s.manifest.name === 'twice');
    expect(twice?.manifest.version).toBe('2.0.0');
  });
});

test('a service not heard from for three heartbeats is unavailable, and stays listed', async () => {
  await withApp(async (consumer, reader) => {
    await consumer.onManifest(message(manifest('quiet', ['a'])), from('connector-quiet'));
    const later = new Date(Date.now() + UNAVAILABLE_AFTER_MS + 1_000);
    expect(await reader.isAvailable('quiet')).toBe(true);
    expect(await reader.isAvailable('quiet', later)).toBe(false);
    expect(await reader.isAvailable('unknown')).toBe(false);
    const quiet = (await reader.services(later)).find((s) => s.manifest.name === 'quiet');
    expect(quiet).toMatchObject({ available: false });
  });
});

const heartbeat = (name: string, at: Date): Message<'connector.heartbeat.v1'> => ({
  id: crypto.randomUUID(),
  type: 'connector.heartbeat',
  version: 1,
  occurredAt: at.toISOString(),
  payload: { name, version: '1.0.0' },
});

test('heartbeats keep a service available; a stale or foreign one changes nothing', async () => {
  await withApp(async (consumer, reader) => {
    const t0 = new Date();
    const after = (ms: number) => new Date(t0.getTime() + ms);
    await consumer.onManifest(message(manifest('beating', ['a']), t0), from('connector-beating'));
    // The manifest was received now: its lastSeenAt is the receipt time, close to t0.

    // Beats every 30 s keep it available well past the first window.
    for (const ms of [30_000, 60_000, 90_000, 120_000]) {
      await consumer.onHeartbeat(heartbeat('beating', after(ms)), from('connector-beating'));
    }
    expect(await reader.isAvailable('beating', after(200_000))).toBe(true);
    expect(await reader.isAvailable('beating', after(120_000 + UNAVAILABLE_AFTER_MS + 1))).toBe(
      false,
    );

    // An old heartbeat delivered late does not move lastSeenAt back.
    await consumer.onHeartbeat(heartbeat('beating', after(1_000)), from('connector-beating'));
    expect(await reader.isAvailable('beating', after(200_000))).toBe(true);

    // Another connector cannot keep it alive.
    const error = await consumer
      .onHeartbeat(heartbeat('beating', after(500_000)), from('connector-other'))
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'forbidden_publisher' });
    expect(await reader.isAvailable('beating', after(500_000))).toBe(false);

    // A heartbeat before any manifest stores nothing.
    await consumer.onHeartbeat(heartbeat('ghost', t0), from('connector-ghost'));
    expect(await reader.isAvailable('ghost')).toBe(false);
  });
});

test('about.json lists a new connector with its nodes, with no change in core', async () => {
  await withApp(async (consumer, _, app) => {
    const fresh = { ...manifest('fresh', ['opened']), reactions: [node('fresh.post')] };
    await consumer.onManifest(message(fresh), from('connector-fresh'));

    const res = await app.inject({ method: 'GET', url: '/api/about.json' });
    expect(res.statusCode).toBe(200);
    const doc = aboutJson.parse(res.json());
    const service = doc.services.find((s) => s.name === 'fresh');
    expect(service).toMatchObject({
      available: true,
      iconUrl: null,
      actions: [{ id: 'fresh.opened', outputs: [{ key: 'title', type: 'string' }] }],
      reactions: [{ id: 'fresh.post' }],
    });
    expect(doc.services.map((s) => s.name)).toEqual([...doc.services.map((s) => s.name)].sort());
  });
});

test('an icon is served sanitized, under a strict CSP, at a URL that changes with it', async () => {
  await withApp(async (consumer, _, app) => {
    const icon =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2" onload="alert(1)">' +
      '<script>alert(2)</script><path d="M0 0h2v2H0z" fill="url(https://evil.test/#p)"/>' +
      '<image href="https://evil.test/t.png"/><rect width="1" height="1"/></svg>';
    await consumer.onManifest(message({ ...manifest('logo', []), icon }), from('connector-logo'));

    const doc = aboutJson.parse(
      (await app.inject({ method: 'GET', url: '/api/about.json' })).json(),
    );
    const url = doc.services.find((s) => s.name === 'logo')?.iconUrl;
    expect(url).toMatch(/^\/api\/catalog\/icons\/logo\.[0-9a-f]{12}\.svg$/);

    const res = await app.inject({ method: 'GET', url: url! });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('image/svg+xml');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.body).toContain('<rect width="1" height="1"');
    for (const banned of ['script', 'alert', 'onload', 'evil.test', '<image']) {
      expect(res.body).not.toContain(banned);
    }

    // A new icon gets a new URL; the old one is gone.
    const next = icon.replace('<rect width="1"', '<rect width="2"');
    await consumer.onManifest(
      message({ ...manifest('logo', []), icon: next }),
      from('connector-logo'),
    );
    expect((await app.inject({ method: 'GET', url: url! })).statusCode).toBe(404);
    for (const bad of ['logo.svg', 'nobody.0123456789ab.svg', '..%2Fetc.0123456789ab.svg']) {
      const miss = await app.inject({ method: 'GET', url: `/api/catalog/icons/${bad}` });
      expect(miss.statusCode, bad).toBe(404);
    }
  });
});
