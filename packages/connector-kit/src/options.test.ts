import { Injectable, Module } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import type { RmqContext } from '@nestjs/microservices';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ConnectorManifest, Message, ParamOption } from '@area/contracts';
import { dbEnv } from '@area/db';
import { MessageFailure } from '@area/messaging';
import { createConnectorApp } from './bootstrap.ts';
import { connectorBaseEnv } from './env.ts';
import { ActionHandler } from './nodes.ts';
import { type OptionsContext, OptionsFor } from './options.ts';
import type { PollFunction } from './poll.ts';
import { TokenClient } from './token.client.ts';

const text = (en: string) => ({ en });
const manifest: ConnectorManifest = {
  schemaVersion: 1,
  name: 'demo',
  version: '0.1.0',
  displayName: text('Demo'),
  description: text('A demo service'),
  color: '#000000',
  auth: {
    type: 'oauth2',
    scopes: [],
    authorizationUrl: 'https://demo.example/authorize',
    tokenUrl: 'https://demo.example/token',
  },
  actions: [
    {
      id: 'demo.posted',
      label: text('Posted'),
      description: text('A message is posted'),
      params: [
        { key: 'server', type: 'select', source: 'dynamic', label: text('Server') },
        {
          key: 'channel',
          type: 'select',
          source: 'dynamic',
          dependsOn: ['server'],
          label: text('Channel'),
        },
      ],
      outputs: [],
    },
  ],
  reactions: [],
};

/** What the providers were called with. */
const calls: OptionsContext[] = [];
let channels: (context: OptionsContext) => Promise<ParamOption[]>;

@Injectable()
class DemoOptions {
  @OptionsFor('demo.posted', 'server')
  async servers(context: OptionsContext) {
    calls.push(context);
    return [{ value: `s-${context.userId}`, label: 'My server' }];
  }

  @OptionsFor('demo.posted', 'channel')
  channels(context: OptionsContext) {
    calls.push(context);
    return channels(context);
  }
}

@Injectable()
class StrayOptions {
  @OptionsFor('demo.posted', 'nope')
  async nope() {
    return [];
  }
}

@Injectable()
class DemoNodes {
  @ActionHandler('demo.posted')
  readonly posted: PollFunction = async () => ({ events: [], cursor: null });
}

const appWith = async (providers: (new (...args: never[]) => unknown)[], m = manifest) => {
  @Module({ providers: [DemoNodes, ...providers] })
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
};

beforeEach(() => {
  // No PostgreSQL nor RabbitMQ: neither is reached by these tests.
  vi.stubEnv('CONNECTOR_DEMO_DATABASE_URL', 'postgres://u:pw@127.0.0.1:1/connector_demo');
  vi.stubEnv('CONNECTOR_DEMO_BROKER_URL', 'amqp://connector-demo:pw@127.0.0.1:1/area');
  vi.stubEnv('LOG_LEVEL', 'fatal');
  calls.length = 0;
  channels = async ({ values }) => [{ value: `${values['server']}/general`, label: 'general' }];
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('startup', () => {
  test('starts when every dynamic parameter has a provider', async () => {
    await (await appWith([DemoOptions])).close();
  });

  test('refuses a dynamic parameter without a provider, or a provider for no parameter', async () => {
    @Injectable()
    class OnlyServers {
      @OptionsFor('demo.posted', 'server')
      async servers() {
        return [];
      }
    }
    await expect(appWith([OnlyServers])).rejects.toThrow(
      'dynamic parameter demo.posted#channel has no @OptionsFor provider',
    );
    await expect(appWith([DemoOptions, StrayOptions])).rejects.toThrow(
      "@OptionsFor('demo.posted#nope') names no dynamic parameter of the manifest",
    );
  });
});

describe('options.request.v1', () => {
  type Handler = {
    options(
      message: Message<'options.request.v1'>,
      ctx: RmqContext,
    ): Promise<Message<'options.reply.v1'>>;
  };

  async function ask(
    param: string,
    { userId = crypto.randomUUID(), values = {}, publisher = 'core' as string | null } = {},
  ) {
    const app = await appWith([DemoOptions]);
    const handler = app
      .get(DiscoveryService)
      .getControllers()
      .map((wrapper) => wrapper.instance as Partial<Handler> & { registry?: unknown })
      .find((instance) => instance?.registry !== undefined) as Handler;
    const reply = await handler.options(
      {
        id: crypto.randomUUID(),
        type: 'options.request',
        version: 1,
        occurredAt: new Date().toISOString(),
        payload: { userId, node: 'demo.posted', param, values },
      },
      {
        getMessage: () => ({ properties: { userId: publisher ?? undefined, headers: {} } }),
      } as never,
    );
    await app.close();
    return reply.payload;
  }

  test("the provider gets the user's token and the values it depends on", async () => {
    const forUser = vi.spyOn(TokenClient.prototype, 'forUser').mockResolvedValue('tok-1');
    const userId = crypto.randomUUID();
    expect(await ask('channel', { userId, values: { server: 's1' } })).toEqual({
      status: 'ok',
      options: [{ value: 's1/general', label: 'general' }],
    });
    expect(forUser).toHaveBeenCalledWith(userId);
    expect(calls).toEqual([{ userId, token: 'tok-1', values: { server: 's1' } }]);

    // Another dependency value, another list.
    expect(await ask('channel', { values: { server: 's2' } })).toMatchObject({
      options: [{ value: 's2/general' }],
    });
  });

  test('only core may ask: anyone else gets unavailable and no provider runs', async () => {
    const forUser = vi.spyOn(TokenClient.prototype, 'forUser').mockResolvedValue('tok-1');
    for (const publisher of ['connector-other', null]) {
      expect(await ask('server', { publisher })).toEqual({ status: 'error', code: 'unavailable' });
    }
    expect(forUser).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  test.each([
    ['token_not_connected', false, 'not_connected'],
    ['token_revoked', false, 'revoked'],
    ['token_refresh_failed', true, 'unavailable'],
    ['token_unavailable', true, 'unavailable'],
  ])('a token failure %s gives %s', async (code, retryable, expected) => {
    vi.spyOn(TokenClient.prototype, 'forUser').mockRejectedValue(
      new MessageFailure(code, 'no token', { retryable }),
    );
    expect(await ask('server')).toEqual({ status: 'error', code: expected });
    expect(calls).toEqual([]);
  });

  test('a failing provider or invalid options give unavailable', async () => {
    vi.spyOn(TokenClient.prototype, 'forUser').mockResolvedValue('tok-1');
    channels = async () => {
      throw new Error('upstream said: secret-body');
    };
    expect(await ask('channel', { values: { server: 's1' } })).toEqual({
      status: 'error',
      code: 'unavailable',
    });
    channels = async () => [{ value: 'x', label: '' }];
    expect(await ask('channel', { values: { server: 's1' } })).toEqual({
      status: 'error',
      code: 'unavailable',
    });
  });

  test('a long list is cut to the contract maximum', async () => {
    vi.spyOn(TokenClient.prototype, 'forUser').mockResolvedValue('tok-1');
    channels = async () =>
      Array.from({ length: 1500 }, (_, i) => ({ value: `c${i}`, label: `c${i}` }));
    const reply = await ask('channel', { values: { server: 's1' } });
    expect(reply.status === 'ok' && reply.options.length).toBe(1000);
  });

  test('a service without auth gets no token and asks for none', async () => {
    const forUser = vi.spyOn(TokenClient.prototype, 'forUser');
    const app = await appWith([DemoOptions], { ...manifest, auth: { type: 'none' } });
    await app.close();
    expect(forUser).not.toHaveBeenCalled();
  });
});
