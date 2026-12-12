import 'reflect-metadata';
import { Ajv } from 'ajv';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { CatalogReader } from '#modules/catalog/catalog.reader.ts';
import { createApp } from './create-app.ts';

// No database here: about.json is checked against the spec with one service of every kind.
vi.spyOn(CatalogReader.prototype, 'services').mockResolvedValue([
  {
    manifest: {
      schemaVersion: 1,
      name: 'demo',
      version: '1.0.0',
      displayName: { en: 'Demo', fr: 'Démo' },
      description: { en: 'A demo service' },
      color: '#123456',
      auth: { type: 'oauth2', scopes: ['read'] },
      actions: [
        {
          id: 'demo.opened',
          label: { en: 'Opened' },
          description: { en: 'Something opened' },
          params: [
            { key: 'repo', type: 'select', source: 'dynamic', label: { en: 'Repository' } },
            { key: 'every', type: 'duration', label: { en: 'Every' }, min: 60 },
          ],
          outputs: [{ key: 'title', type: 'string', label: { en: 'Title' } }],
        },
      ],
      reactions: [
        {
          id: 'demo.post',
          label: { en: 'Post' },
          description: { en: 'Posts something' },
          params: [
            {
              key: 'kind',
              type: 'select',
              label: { en: 'Kind' },
              options: [{ value: 'a', label: { en: 'A' } }],
            },
          ],
          outputs: [],
        },
      ],
    },
    iconUrl: '/api/catalog/icons/demo.0123456789ab.svg',
    available: false,
    lastSeenAt: new Date(),
  },
]);

const app = await createApp();
beforeAll(() => app.init().then(() => app.getHttpAdapter().getInstance().ready()));
afterAll(() => app.close());

interface Spec {
  paths: Record<string, { get?: { responses: Record<string, unknown> } }>;
}

const pointer = (path: string) => path.replaceAll('~', '~0').replaceAll('/', '~1');

// The contract between clients and server: every GET without parameters that the spec
// documents must answer with a status it documents, and a body that validates against the
// schema documented for that status (e.g. /api/health is 503 here: no broker in tests). A GET
// that documents a 401 needs a session: without one it must answer 401 (its 200 body is checked
// by the module's own integration tests).
test('the real responses match the OpenAPI spec', async () => {
  const res = await app.inject({ method: 'GET', url: '/api/openapi.json' });
  expect(res.statusCode).toBe(200);
  const spec = res.json<Spec>();
  expect(Object.keys(spec.paths)).toContain('/api/ping');
  expect(Object.keys(spec.paths)).toContain('/api/auth/google/id-token');

  const ajv = new Ajv({ strict: false });
  ajv.addSchema(spec, 'spec');
  for (const [path, item] of Object.entries(spec.paths)) {
    if (!item.get || path.includes('{')) continue;
    if ('401' in item.get.responses) {
      expect((await app.inject({ method: 'GET', url: path })).statusCode, path).toBe(401);
      continue;
    }
    const real = await app.inject({ method: 'GET', url: path });
    expect(Object.keys(item.get.responses), `${path} documents ${real.statusCode}`).toContain(
      String(real.statusCode),
    );
    const validate = ajv.getSchema(
      `spec#/paths/${pointer(path)}/get/responses/${real.statusCode}/content/application~1json/schema`,
    );
    expect(validate, `${path} documents a ${real.statusCode} JSON schema`).toBeDefined();
    expect(validate!(real.json()), `${path}: ${ajv.errorsText(validate!.errors)}`).toBe(true);
  }
});

// The committed copy makes a contract change visible in review. Vitest refuses to write
// snapshots in CI, so any drift fails there; after an endpoint change run `pnpm --filter @area/core test -u`.
test('the committed openapi.json matches the served spec', async () => {
  const res = await app.inject({ method: 'GET', url: '/api/openapi.json' });
  await expect(JSON.stringify(res.json(), null, 2) + '\n').toMatchFileSnapshot('../openapi.json');
});

test('a body that disagrees with the spec is rejected (the check is not vacuous)', async () => {
  const spec = (await app.inject({ method: 'GET', url: '/api/openapi.json' })).json<Spec>();
  const ajv = new Ajv({ strict: false });
  ajv.addSchema(spec, 'spec');
  const validate = ajv.getSchema(
    'spec#/paths/~1api~1ping/get/responses/200/content/application~1json/schema',
  )!;
  expect(validate({ state: 'ok' })).toBe(false);
});

test('the UI is Scalar and its bundle is served by core, not by a CDN', async () => {
  const res = await app.inject({ method: 'GET', url: '/api/docs' });
  expect(res.statusCode).toBe(200);
  expect(res.headers['content-type']).toContain('text/html');
  expect(res.body).toContain('Scalar API Reference');
  const sources = [...res.body.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]!);
  expect(sources).toHaveLength(1);
  expect(sources[0]).toMatch(/^\/api\/scalar\.[0-9a-f]{12}\.js$/);
  expect(res.body).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);

  const bundle = await app.inject({ method: 'GET', url: sources[0]! });
  expect(bundle.statusCode).toBe(200);
  expect(bundle.headers['content-type']).toContain('javascript');
  expect(bundle.headers['cache-control']).toContain('immutable');
  expect(bundle.rawPayload.length).toBeGreaterThan(1_000_000);
});

test('the UI hides the Scalar cloud and promo controls', async () => {
  const res = await app.inject({ method: 'GET', url: '/api/docs' });
  // The page calls Scalar.createApiReference('#app', {...JSON...}).
  const json = /createApiReference\('#app', (\{[\s\S]*\})\s*\)/.exec(res.body)?.[1] ?? '';
  const decoded = JSON.parse(json);
  expect(decoded).toMatchObject({
    showDeveloperTools: 'never',
    agent: { disabled: true },
    mcp: { disabled: true },
    telemetry: false,
  });
});
