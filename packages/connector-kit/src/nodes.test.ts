import { Injectable, Module } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ConnectorManifest, KeyValues } from '@area/contracts';
import { dbEnv } from '@area/db';
import { createConnectorApp } from './bootstrap.ts';
import { connectorBaseEnv } from './env.ts';
import {
  ActionHandler,
  type GuardedNode,
  NodeGuard,
  NodeRegistry,
  type ReactionFunction,
  ReactionHandler,
} from './nodes.ts';
import type { PollContext, PollFunction } from './poll.ts';

const text = (en: string) => ({ en });
const node = (id: string) => ({
  id,
  label: text(id),
  description: text(id),
  params: [],
  outputs: [],
});
const manifest: ConnectorManifest = {
  schemaVersion: 1,
  name: 'demo',
  version: '0.1.0',
  displayName: text('Demo'),
  description: text('A demo service'),
  color: '#000000',
  auth: { type: 'none' },
  actions: [node('demo.posted')],
  reactions: [node('demo.send')],
};

@Injectable()
class DemoNodes {
  private readonly prefix = 'sent:';

  // A property, as the connectors write them.
  @ActionHandler('demo.posted')
  readonly posted: PollFunction = async ({ cursor }) => ({ events: [], cursor });

  // A method: it keeps its `this`.
  @ReactionHandler('demo.send')
  async send({ params }: Parameters<ReactionFunction>[0]): Promise<KeyValues> {
    return { id: `${this.prefix}${String(params['to'])}` };
  }
}

type Provider = new (...args: never[]) => unknown;
async function appWith(providers: Provider[], m = manifest) {
  @Module({ providers })
  class DemoModule {}
  const app = await createConnectorApp({
    manifest: m,
    db: { name: 'connector_demo', envPrefix: 'CONNECTOR_DEMO' },
    env: connectorBaseEnv.extend(dbEnv('CONNECTOR_DEMO')),
    imports: [DemoModule],
    config: { ignoreEnvFile: true },
  });
  await app.init();
  return app;
}
const job = (params: KeyValues = {}) => ({
  runId: crypto.randomUUID(),
  attempt: 1,
  try: 1,
  nodeId: 'node_1',
  userId: 'user-1',
  reaction: 'demo.send',
  params,
});
const context: PollContext = {
  triggerId: 't',
  userId: 'user-1',
  params: { channel: 'c1' },
  enabledAt: new Date(0),
  cursor: 7,
  accessToken: 'tok-1',
  maxEvents: 50,
};

beforeEach(() => {
  // No PostgreSQL nor RabbitMQ: neither is reached by these tests.
  vi.stubEnv('CONNECTOR_DEMO_DATABASE_URL', 'postgres://u:pw@127.0.0.1:1/connector_demo');
  vi.stubEnv('CONNECTOR_DEMO_BROKER_URL', 'amqp://connector-demo:pw@127.0.0.1:1/area');
  vi.stubEnv('LOG_LEVEL', 'fatal');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('startup', () => {
  test('routes each node of the manifest to its handler', async () => {
    const app = await appWith([DemoNodes]);
    const registry = app.get(NodeRegistry);
    expect(await registry.action('demo.posted')!(context)).toEqual({ events: [], cursor: 7 });
    expect(await registry.reaction('demo.send')!(job({ to: 'bob' }))).toEqual({ id: 'sent:bob' });
    expect(registry.action('demo.send')).toBeUndefined();
    expect(registry.reaction('constructor')).toBeUndefined();
    await app.close();
  });

  test('refuses a node without a handler, and names every one', async () => {
    await expect(appWith([])).rejects.toThrow(
      'action demo.posted has no @ActionHandler; reaction demo.send has no @ReactionHandler',
    );
  });

  test('refuses a handler for no node, two handlers for one, or one that is not a function', async () => {
    await expect(appWith([DemoNodes], { ...manifest, reactions: [] })).rejects.toThrow(
      "@ReactionHandler('demo.send') names no reaction of the manifest",
    );
    @Injectable()
    class Twice {
      @ReactionHandler('demo.send')
      readonly send: ReactionFunction = async () => ({});
    }
    await expect(appWith([DemoNodes, Twice])).rejects.toThrow(
      'two handlers for the reaction demo.send',
    );
    @Injectable()
    class Unset {
      @ReactionHandler('demo.send')
      readonly send!: ReactionFunction;
    }
    await expect(appWith([Unset])).rejects.toThrow('Unset.send is not a function');
  });
});

test('a guard runs before every node, and its refusal stops the node', async () => {
  const seen: GuardedNode[] = [];
  const ran = vi.fn();
  @Injectable()
  class Guarded {
    @NodeGuard()
    async check(guarded: GuardedNode) {
      seen.push(guarded);
      if (guarded.params['channel'] === 'forbidden') throw new Error('refused');
    }
    @ActionHandler('demo.posted')
    readonly posted: PollFunction = async () => (ran(), { events: [], cursor: null });
    @ReactionHandler('demo.send')
    readonly send: ReactionFunction = async () => (ran(), {});
  }
  const app = await appWith([Guarded]);
  const registry = app.get(NodeRegistry);

  await registry.action('demo.posted')!(context);
  await registry.reaction('demo.send')!(job({ channel: 'c1' }));
  expect(ran).toHaveBeenCalledTimes(2);
  expect(seen).toEqual([
    {
      kind: 'action',
      node: 'demo.posted',
      userId: 'user-1',
      params: { channel: 'c1' },
      accessToken: 'tok-1',
    },
    {
      kind: 'reaction',
      node: 'demo.send',
      userId: 'user-1',
      params: { channel: 'c1' },
      accessToken: undefined,
    },
  ]);

  const forbidden = { channel: 'forbidden' };
  await expect(registry.action('demo.posted')!({ ...context, params: forbidden })).rejects.toThrow(
    'refused',
  );
  await expect(registry.reaction('demo.send')!(job(forbidden))).rejects.toThrow('refused');
  expect(ran).toHaveBeenCalledTimes(2);
  await app.close();
});
