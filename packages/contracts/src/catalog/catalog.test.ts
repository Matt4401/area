import { describe, expect, test } from 'vitest';
import {
  aboutJson,
  type ConnectorManifest,
  connectorManifest,
  DEFAULT_POLL_INTERVAL_SECONDS,
  MAX_ICON_BYTES,
  MIN_POLL_INTERVAL_SECONDS,
  type ParamDescriptor,
  paramTypes,
  pollIntervalSeconds,
} from './about.js';

const text = (en: string) => ({ en, fr: `${en} (fr)` });

// Every parameter type and every output type, in one manifest.
const params: ParamDescriptor[] = [
  {
    key: 'title',
    type: 'string',
    label: text('Title'),
    minLength: 1,
    maxLength: 80,
    pattern: '^\\S',
  },
  { key: 'body', type: 'text', label: text('Body'), required: false, maxLength: 2000 },
  {
    key: 'count',
    type: 'number',
    label: text('Count'),
    min: 1,
    max: 10,
    integer: true,
    default: 1,
  },
  { key: 'draft', type: 'boolean', label: text('Draft'), default: false },
  {
    key: 'priority',
    type: 'select',
    label: text('Priority'),
    options: [
      { value: 'low', label: text('Low') },
      { value: 'high', label: text('High') },
    ],
  },
  { key: 'guild', type: 'select', label: text('Server'), source: 'dynamic' },
  {
    key: 'channels',
    type: 'select',
    label: text('Channels'),
    source: 'dynamic',
    multiple: true,
    dependsOn: ['guild'],
  },
  { key: 'at', type: 'datetime', label: text('At') },
  { key: 'every', type: 'duration', label: text('Every'), min: 60, default: 900 },
];

const manifest = (): ConnectorManifest => structuredClone(base);

const base: ConnectorManifest = {
  schemaVersion: 1,
  name: 'demo-chat',
  version: '1.2.0-beta.1',
  displayName: text('Demo chat'),
  description: { en: 'A chat service' },
  color: '#5865F2',
  icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>',
  auth: {
    type: 'oauth2',
    scopes: ['identify', 'guilds'],
    authorizationUrl: 'https://chat.example/oauth2/authorize',
    tokenUrl: 'https://chat.example/oauth2/token',
    revocationUrl: 'https://chat.example/oauth2/revoke',
  },
  actions: [
    {
      id: 'demo-chat.message_posted',
      label: text('Message posted'),
      description: text('A message is posted in a channel'),
      params: [],
      outputs: [
        { key: 'text', type: 'string', label: text('Text') },
        { key: 'length', type: 'number', label: text('Length') },
        { key: 'pinned', type: 'boolean', label: text('Pinned') },
        { key: 'postedAt', type: 'datetime', label: text('Posted at') },
      ],
    },
  ],
  reactions: [
    {
      id: 'demo-chat.send_message',
      label: text('Send a message'),
      description: text('Posts a message'),
      deprecated: true,
      params,
      outputs: [],
    },
  ],
};

const rejects = (mutate: (m: ConnectorManifest & Record<string, unknown>) => void) => {
  const m = manifest() as ConnectorManifest & Record<string, unknown>;
  mutate(m);
  return connectorManifest.safeParse(m).success === false;
};
const reaction = (m: ConnectorManifest) => m.reactions[0]!;

describe('connectorManifest', () => {
  test('a manifest with every parameter type and output type parses', () => {
    expect(connectorManifest.parse(manifest())).toEqual(manifest());
    expect(new Set(params.map((p) => p.type))).toEqual(new Set(paramTypes));
  });

  test('an Action declares a poll interval of at least 30 s, or gets the default', () => {
    const action = (m: ConnectorManifest) => m.actions[0] as { pollIntervalSeconds?: number };
    expect(MIN_POLL_INTERVAL_SECONDS).toBe(30);
    expect(rejects((m) => (action(m).pollIntervalSeconds = 29))).toBe(true);
    expect(rejects((m) => (action(m).pollIntervalSeconds = 30.5))).toBe(true);
    expect(rejects((m) => (action(m).pollIntervalSeconds = 30))).toBe(false);
    expect(pollIntervalSeconds({ pollIntervalSeconds: 120 })).toBe(120);
    expect(pollIntervalSeconds({})).toBe(DEFAULT_POLL_INTERVAL_SECONDS);
  });

  test('a REAction has no poll interval', () => {
    expect(
      rejects((m) => ((m.reactions[0] as Record<string, unknown>).pollIntervalSeconds = 60)),
    ).toBe(true);
  });

  test('a minimal manifest parses: no icon, no node, auth none', () => {
    const m = { ...manifest(), auth: { type: 'none' }, actions: [], reactions: [] };
    delete (m as Partial<ConnectorManifest>).icon;
    expect(connectorManifest.safeParse(m).success).toBe(true);
  });

  test('OAuth2 endpoints must be https', () => {
    expect(
      rejects((m) => {
        if (m.auth.type === 'oauth2') m.auth.tokenUrl = 'http://chat.example/oauth2/token';
      }),
    ).toBe(true);
    expect(rejects((m) => (m.auth = { type: 'oauth2', scopes: [] } as never))).toBe(true);
  });

  test('OAuth2 authorization parameters come from a closed list', () => {
    const withParams = (params: Record<string, unknown>) => {
      const m = manifest();
      if (m.auth.type === 'oauth2') m.auth.authorizationParams = params as never;
      return connectorManifest.safeParse(m).success;
    };
    expect(withParams({ access_type: 'offline', prompt: 'consent' })).toBe(true);
    expect(withParams({ permissions: '2048' })).toBe(true);
    expect(withParams({ permissions: 'all' })).toBe(false);
    for (const reserved of [
      'state',
      'redirect_uri',
      'client_id',
      'code_challenge',
      'code_challenge_method',
      'response_type',
      'scope',
    ]) {
      expect(withParams({ [reserved]: 'x' }), reserved).toBe(false);
    }
    expect(withParams({ access_type: 1 })).toBe(false);
    expect(withParams({ prompt: '' })).toBe(false);
  });

  test('an unknown parameter type is rejected', () => {
    expect(rejects((m) => ((reaction(m).params[0] as { type: string }).type = 'color'))).toBe(true);
  });

  test('a select without options nor dynamic source is rejected', () => {
    expect(
      rejects((m) => {
        reaction(m).params[4] = { key: 'p', type: 'select', label: text('P') } as ParamDescriptor;
      }),
    ).toBe(true);
    expect(
      rejects((m) => {
        reaction(m).params[4] = { key: 'p', type: 'select', label: text('P'), options: [] };
      }),
    ).toBe(true);
  });

  test('dependsOn naming an unknown parameter or itself is rejected', () => {
    const dynamic = (dependsOn: string[]) => (m: ConnectorManifest) => {
      reaction(m).params[6] = { ...(params[6] as object), dependsOn } as ParamDescriptor;
    };
    expect(rejects(dynamic(['server']))).toBe(true);
    expect(rejects(dynamic(['channels']))).toBe(true);
    expect(rejects(dynamic(['guild']))).toBe(false);
  });

  test('a text without en is rejected', () => {
    expect(rejects((m) => (m.displayName = { fr: 'Chat' } as never))).toBe(true);
    expect(rejects((m) => (m.description = { en: '  ' }))).toBe(true);
  });

  test('every node must declare its outputs', () => {
    expect(
      rejects((m) => delete (reaction(m) as Partial<ReturnType<typeof reaction>>).outputs),
    ).toBe(true);
  });

  test('a node id outside the service is rejected', () => {
    expect(rejects((m) => (reaction(m).id = 'github.send_message'))).toBe(true);
    expect(rejects((m) => (reaction(m).id = 'send_message'))).toBe(true);
  });

  test('duplicate node ids, param keys or output keys are rejected', () => {
    expect(rejects((m) => (reaction(m).id = 'demo-chat.message_posted'))).toBe(true);
    expect(rejects((m) => (reaction(m).params[1]!.key = 'title'))).toBe(true);
    expect(rejects((m) => (m.actions[0]!.outputs[1]!.key = 'text'))).toBe(true);
  });

  test('an unknown field is rejected, at every level', () => {
    expect(rejects((m) => (m.homepage = 'https://example.com'))).toBe(true);
    expect(rejects((m) => ((reaction(m) as Record<string, unknown>).secret = 'x'))).toBe(true);
    expect(rejects((m) => ((reaction(m).params[0] as Record<string, unknown>).x = 1))).toBe(true);
  });

  test('the icon is an SVG of at most 16 KB', () => {
    expect(rejects((m) => (m.icon = 'data:image/png;base64,AAAA'))).toBe(true);
    const big = `<svg>${'a'.repeat(MAX_ICON_BYTES)}</svg>`;
    expect(rejects((m) => (m.icon = big))).toBe(true);
  });

  test('bad service fields are rejected', () => {
    expect(rejects((m) => (m.name = 'Demo'))).toBe(true);
    expect(rejects((m) => (m.version = 'v1'))).toBe(true);
    expect(rejects((m) => (m.color = 'blue'))).toBe(true);
  });
});

describe('aboutJson', () => {
  test('a service from a manifest, with icon URL and availability, parses', () => {
    const service: Partial<ConnectorManifest> = manifest();
    delete service.icon;
    // about.json shows clients the scopes, never the endpoints.
    service.auth = { type: 'oauth2', scopes: ['identify', 'guilds'] } as ConnectorManifest['auth'];
    const doc = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      services: [
        {
          ...service,
          iconUrl: '/api/catalog/icons/demo-chat.0123456789ab.svg',
          available: false,
          lastSeenAt: new Date().toISOString(),
        },
      ],
    };
    expect(aboutJson.parse(doc)).toEqual(doc);
  });

  test('about.json never carries the OAuth2 endpoints', () => {
    const service: Partial<ConnectorManifest> = manifest();
    delete service.icon;
    const doc = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      services: [
        { ...service, iconUrl: null, available: true, lastSeenAt: new Date().toISOString() },
      ],
    };
    expect(aboutJson.safeParse(doc).success).toBe(false);
  });

  test('about.json never carries the raw icon', () => {
    const doc = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      services: [
        { ...manifest(), iconUrl: null, available: true, lastSeenAt: new Date().toISOString() },
      ],
    };
    expect(aboutJson.safeParse(doc).success).toBe(false);
  });
});
