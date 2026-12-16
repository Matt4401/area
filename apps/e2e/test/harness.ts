// The stack of the acceptance scenarios: a real PostgreSQL and RabbitMQ (Testcontainers), the
// engine of core and two connectors in this process. Third parties are one local HTTP stub.
import 'reflect-metadata';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import {
  Controller,
  type DynamicModule,
  type INestApplication,
  Injectable,
  Module,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Payload } from '@nestjs/microservices';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { createConfigModule } from '@area/config';
import {
  ActionHandler,
  type ConnectorOptions,
  connectorBaseEnv,
  connectorQueue,
  createConnectorApp,
  PollError,
  type PollFunction,
  type ReactionFunction,
  ReactionHandler,
} from '@area/connector-kit';
import type { KeyValues, Message, WorkflowGraph } from '@area/contracts';
import { DbModule, dbEnv, type Db, getDbToken, runMigrations } from '@area/db';
import {
  brokerEnv,
  CORE_QUEUES,
  consumeQueues,
  MessagingClient,
  MessagingModule,
  OnMessage,
  OnRequest,
  OutboxModule,
} from '@area/messaging';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { z } from 'zod';
// The engine is core's own code: the scenarios run it as it is, minus the modules it only reads.
import { EngineConsumer } from '../../core/src/modules/engine/engine.consumer.ts';
import { EngineRepository } from '../../core/src/modules/engine/engine.repository.ts';
import { EngineService } from '../../core/src/modules/engine/engine.service.ts';
import type { CatalogReader } from '../../core/src/modules/catalog/catalog.reader.ts';
import { PollScheduler } from '../../core/src/modules/scheduler/poll.scheduler.ts';
import {
  type EnabledTrigger,
  triggerIdOf,
  WorkflowReader,
} from '../../core/src/modules/workflow/workflow.reader.ts';
import { startBroker, type TestBroker, until } from '../../../packages/messaging/test/broker.ts';

export const RETRY_DELAYS_MS = [200, 400, 800];
const PG_IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
const PASSWORD = 'e2e-pw';
const CONNECTORS = ['github', 'discord'] as const;
const prefixOf = (name: string) => `CONNECTOR_${name.toUpperCase()}` as Uppercase<string>;
const folder = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));

/** What the stand-in for GitHub and Discord answers. */
export type StubReply = { status: number; body?: unknown };

export interface Stub {
  readonly url: string;
  /** Every request received, in order. */
  readonly calls: { path: string; body: unknown }[];
  /** Decides each answer; the default is `200 {}`. */
  reply: (path: string, body: unknown, n: number) => StubReply;
  /** What `GET /github.issues` lists, in creation order. */
  readonly issues: StubIssue[];
  reset(): void;
  stop(): Promise<void>;
}

async function startStub(): Promise<Stub> {
  const stub: Stub = {
    url: '',
    calls: [],
    reply: () => ({ status: 200, body: {} }),
    issues: [],
    reset() {
      stub.calls.length = 0;
      stub.issues.length = 0;
      stub.reply = () => ({ status: 200, body: {} });
    },
    stop: () => new Promise((resolve) => server.close(() => resolve())),
  };
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const path = req.url!.slice(1).split('?')[0]!;
      const body: unknown = JSON.parse(Buffer.concat(chunks).toString() || 'null');
      const nth = stub.calls.filter((c) => c.path === path).length + 1;
      stub.calls.push({ path, body });
      const { status, body: answer } =
        req.method === 'GET' && path === 'github.issues'
          ? { status: 200, body: stub.issues }
          : stub.reply(path, body, nth);
      res
        .writeHead(status, { 'content-type': 'application/json' })
        .end(JSON.stringify(answer ?? {}));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  (stub as { url: string }).url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return stub;
}

/** Hooks a test sets to break a connector at a precise point. */
export interface ConnectorHooks {
  /** Runs after the third party answered, before the result is stored. */
  afterEffect?: (job: Message<'reaction.job.v1'>['payload']) => Promise<void>;
}

export interface RunningConnector {
  readonly app: INestApplication;
  /** What a crash leaves: the process is gone, its unacked message goes back to the queue. */
  close(): Promise<void>;
}

/** An issue the GitHub stand-in lists, as its API would (`GET /github.issues`). */
export interface StubIssue {
  readonly id: number;
  readonly title: string;
  readonly createdAt: Date;
}

export interface Stack {
  readonly stub: Stub;
  readonly broker: TestBroker;
  /** The engine's database. */
  readonly engineDb: Db;
  /** The owner of every workflow. */
  readonly userId: string;
  /** Issues `github.issue_opened` finds when it polls; push to open one. */
  readonly issues: StubIssue[];
  /** The credentials stand-in: users whose connection is revoked, and the rejections reported. */
  readonly credentials: { revoked: Set<string>; tokenRequests: number; rejected: string[] };
  /** Registers a workflow the engine may run; returns its id (the trigger id, MVP). Enabled. */
  addWorkflow(graph: WorkflowGraph): string;
  /** Enables or disables a workflow; enabling restarts its trigger (a new `enabledAt`). */
  setEnabled(workflowId: string, enabled: boolean): void;
  /**
   * Runs one scheduler sweep, as its 5 s interval would, on a clock that moves one poll interval
   * per call: each sweep ticks every enabled trigger once. Returns the ticks published.
   */
  sweep(): Promise<number>;
  /** Sends an `event.detected` message, as a connector's trigger would. */
  fire(workflowId: string, data: KeyValues, eventKey?: string): Promise<void>;
  startConnector(
    name: (typeof CONNECTORS)[number],
    hooks?: ConnectorHooks,
  ): Promise<RunningConnector>;
  /** A connector's own database. */
  connectorDb(name: (typeof CONNECTORS)[number]): Db;
  /** Takes every message out of a queue (one without a consumer, such as a dead-letter queue). */
  peek(queue: string): Promise<unknown[]>;
  stop(): Promise<void>;
}

/** Poll interval of `github.issue_opened` in the stand-in catalog: the contract's minimum. */
export const POLL_INTERVAL_S = 30;

/**
 * `github.issue_opened`, as a real Action polls it: issues after the cursor (the last id seen),
 * created since `enabledAt`, keyed by their immutable id. One GET to the stub per poll.
 */
const issueOpened =
  (stub: Stub): PollFunction =>
  async ({ cursor, enabledAt, maxEvents, accessToken }) => {
    const res = await fetch(`${stub.url}/github.issues`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok)
      throw new PollError(`http_${res.status}`, 'issues refused', { status: res.status });
    const after = typeof cursor === 'number' ? cursor : 0;
    const issues = ((await res.json()) as { id: number; title: string; createdAt: string }[])
      .filter((issue) => issue.id > after && new Date(issue.createdAt) >= enabledAt)
      .slice(0, maxEvents);
    return {
      events: issues.map((issue) => ({ key: `issue:${issue.id}`, data: { title: issue.title } })),
      cursor: issues.at(-1)?.id ?? after,
    };
  };

/** A node of a manifest, reduced to what the kit checks. */
const node = (id: string) => ({
  id,
  label: { en: id },
  description: { en: id },
  params: [],
  outputs: [],
});

/** The nodes the scenarios use, as the connectors' manifests declare them. */
const NODES = {
  github: {
    actions: ['github.issue_opened'],
    reactions: ['github.add_label', 'github.assign', 'github.comment'],
  },
  discord: { actions: [], reactions: ['discord.send_message', 'discord.send_dm'] },
} as const;

/**
 * The handlers of a connector, run by connector-kit: one POST to the stub per REAction, and
 * `github.issue_opened` polled from it.
 */
function nodesModule(name: keyof typeof NODES, stub: Stub, hooks: ConnectorHooks) {
  @Injectable()
  class Nodes {
    readonly issueOpened: PollFunction = issueOpened(stub);

    readonly react: ReactionFunction = async (job) => {
      const res = await fetch(`${stub.url}/${job.reaction}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(job.params),
      });
      if (!res.ok)
        throw Object.assign(new Error(`stub answered ${res.status}`), { status: res.status });
      await hooks.afterEffect?.(job);
      return (await res.json()) as KeyValues;
    };
  }
  for (const id of NODES[name].actions) ActionHandler(id)(Nodes.prototype, 'issueOpened');
  for (const id of NODES[name].reactions) ReactionHandler(id)(Nodes.prototype, 'react');

  @Module({ providers: [Nodes] })
  class NodesModule {}
  return NodesModule;
}

@Module({})
class CoreTestModule {}

/** Stand-in for core's credentials module: the token RPC, and rejected tokens (#307). */
function credentialsStandIn(state: Stack['credentials']) {
  @Controller()
  class Credentials {
    @OnRequest(CORE_QUEUES.credentials, 'token.request.v1')
    token(@Payload() message: Message<'token.request.v1'>): Message<'token.reply.v1'> {
      state.tokenRequests++;
      const revoked = state.revoked.has(message.payload.userId);
      return {
        id: crypto.randomUUID(),
        type: 'token.reply',
        version: 1,
        occurredAt: new Date().toISOString(),
        payload: revoked
          ? { status: 'error', code: 'revoked' }
          : {
              status: 'ok',
              accessToken: 'e2e-token',
              expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
            },
      };
    }

    @OnMessage(CORE_QUEUES.credentials, 'credential.rejected.v1')
    rejected(@Payload() message: Message<'credential.rejected.v1'>): void {
      state.rejected.push(message.payload.userId);
    }
  }
  return Credentials;
}

export async function startStack(): Promise<Stack> {
  const pg: StartedPostgreSqlContainer = await new PostgreSqlContainer(PG_IMAGE).start();
  const broker = await startBroker({
    user: 'area',
    password: PASSWORD,
    queues: [CORE_QUEUES.engine, CORE_QUEUES.credentials, ...CONNECTORS.map(connectorQueue)],
    retryDelaysMs: RETRY_DELAYS_MS,
  });
  const stub = await startStub();
  const brokerUrl = broker.url('area', PASSWORD);

  const databases = ['engine', 'scheduler', ...CONNECTORS.map((c) => `connector_${c}`)];
  for (const database of databases) {
    await pg.exec([
      'psql',
      '-U',
      pg.getUsername(),
      '-d',
      pg.getDatabase(),
      '-c',
      `create database ${database}`,
    ]);
  }
  const urlOf = (database: string) =>
    `postgres://${pg.getUsername()}:${pg.getPassword()}@${pg.getHost()}:${pg.getPort()}/${database}`;

  const connectorMigrations = folder('../../connector-template/src/db/migrations');
  await runMigrations(
    [
      {
        name: 'engine',
        envPrefix: 'ENGINE',
        migrationsFolder: folder('../../core/src/modules/engine/db/migrations'),
      },
      {
        name: 'scheduler',
        envPrefix: 'SCHEDULER',
        migrationsFolder: folder('../../core/src/modules/scheduler/db/migrations'),
      },
      ...CONNECTORS.map((c) => ({
        name: `connector_${c}`,
        envPrefix: prefixOf(c),
        migrationsFolder: connectorMigrations,
      })),
    ],
    {
      env: Object.fromEntries([
        ['ENGINE_MIGRATION_DATABASE_URL', urlOf('engine')],
        ['SCHEDULER_MIGRATION_DATABASE_URL', urlOf('scheduler')],
        ...CONNECTORS.map((c) => [
          `CONNECTOR_${c.toUpperCase()}_MIGRATION_DATABASE_URL`,
          urlOf(`connector_${c}`),
        ]),
      ]),
      log: () => {},
    },
  );

  // Everything the services read from their environment, set once for this process.
  const env: Record<string, string> = {
    ENGINE_DATABASE_URL: urlOf('engine'),
    SCHEDULER_DATABASE_URL: urlOf('scheduler'),
    CORE_BROKER_URL: brokerUrl,
    BROKER_RETRY_DELAYS_MS: RETRY_DELAYS_MS.join(' '),
    RUN_VALUE_MAX_BYTES: '65536',
    NODE_ENV: 'test',
    LOG_LEVEL: 'error',
  };
  for (const c of CONNECTORS) {
    const prefix = `CONNECTOR_${c.toUpperCase()}`;
    env[`${prefix}_DATABASE_URL`] = urlOf(`connector_${c}`);
    env[`${prefix}_BROKER_URL`] = brokerUrl;
  }
  Object.assign(process.env, env);

  // The workflow module is not part of these scenarios: engine and scheduler read this map.
  const workflows = new Map<
    string,
    { graph: WorkflowGraph; enabled: boolean; enabledAt: Date | null }
  >();
  const userId = crypto.randomUUID();
  const reader = {
    trigger: async (id: string) => {
      const workflow = workflows.get(id);
      return (
        workflow && {
          workflowId: id,
          userId,
          enabled: workflow.enabled,
          version: 1,
          graph: workflow.graph,
        }
      );
    },
    enabledTriggers: async (): Promise<EnabledTrigger[]> =>
      [...workflows].flatMap(([id, { graph, enabled, enabledAt }]) => {
        const trigger = graph.nodes.trigger;
        if (!enabled || !enabledAt || !trigger?.ref) return [];
        const params = trigger.params as EnabledTrigger['params'];
        return [
          {
            triggerId: triggerIdOf(id),
            workflowId: id,
            userId,
            action: trigger.ref,
            params,
            enabledAt,
          },
        ];
      }),
  };
  // The catalog: both connectors up, github.issue_opened polled every POLL_INTERVAL_S.
  const catalog = {
    services: async () =>
      CONNECTORS.map((name) => ({
        manifest: {
          name,
          actions:
            name === 'github'
              ? [{ id: 'github.issue_opened', pollIntervalSeconds: POLL_INTERVAL_S }]
              : [],
          reactions: [],
        },
        available: true,
      })),
  } as unknown as CatalogReader;
  const credentials: Stack['credentials'] = { revoked: new Set(), tokenRequests: 0, rejected: [] };

  const coreEnv = z.object({
    ...dbEnv('ENGINE'),
    ...dbEnv('SCHEDULER'),
    ...brokerEnv('CORE'),
    // Same shape as core's own env (apps/core/src/env.ts): one delay per retry.
    BROKER_RETRY_DELAYS_MS: z
      .string()
      .transform((list) => list.trim().split(/\s+/).map(Number))
      .pipe(z.array(z.int().min(1)).min(1)),
    RUN_VALUE_MAX_BYTES: z.coerce.number().int().min(1_024),
  });
  const coreModule: DynamicModule = {
    module: CoreTestModule,
    imports: [
      await createConfigModule(coreEnv, { ignoreEnvFile: true }),
      DbModule.forRoot({ name: 'engine', envPrefix: 'ENGINE' }),
      DbModule.forRoot({ name: 'scheduler', envPrefix: 'SCHEDULER' }),
      MessagingModule.forRoot({ envPrefix: 'CORE' }),
      OutboxModule.forRoot({ db: 'engine' }),
    ],
    controllers: [EngineConsumer, credentialsStandIn(credentials)],
    providers: [EngineRepository, EngineService, { provide: WorkflowReader, useValue: reader }],
  };
  const core = await NestFactory.create(coreModule, new FastifyAdapter(), {
    logger: false,
    abortOnError: false,
  });
  consumeQueues(core, 'CORE', [{ queue: CORE_QUEUES.engine }, { queue: CORE_QUEUES.credentials }]);
  // The real sweep of core, driven by the scenarios instead of its 5 s interval.
  const scheduler = new PollScheduler(
    core.get<Db>(getDbToken('scheduler'), { strict: false }),
    reader as unknown as WorkflowReader,
    catalog,
    core.get(MessagingClient),
  );
  let clock = Date.now();
  await core.startAllMicroservices();
  await core.init();

  const running: INestApplication[] = [];
  const connectorEnv = (prefix: string) =>
    connectorBaseEnv.extend({ ...dbEnv(prefix as Uppercase<string>) });

  async function startConnector(name: (typeof CONNECTORS)[number], hooks: ConnectorHooks = {}) {
    const db = { name: `connector_${name}`, envPrefix: prefixOf(name) } as const;
    const options: ConnectorOptions = {
      manifest: {
        schemaVersion: 1,
        name,
        version: '0.0.0',
        displayName: { en: name },
        description: { en: `${name}, as the e2e scenarios see it` },
        color: '#6750a4',
        // GitHub's polls run with the user's token, as in production.
        auth:
          name === 'github'
            ? {
                type: 'oauth2',
                scopes: [],
                authorizationUrl: 'https://github.example/authorize',
                tokenUrl: 'https://github.example/token',
              }
            : { type: 'none' },
        actions: NODES[name].actions.map(node),
        reactions: NODES[name].reactions.map(node),
      },
      env: connectorEnv(db.envPrefix),
      db,
      imports: [nodesModule(name, stub, hooks)],
      config: { ignoreEnvFile: true },
    };
    const app = await createConnectorApp(options);
    // Handlers first, as `bootstrapConnector` does: the queue may already hold work.
    await app.init();
    await app.startAllMicroservices();
    running.push(app);
    return {
      app,
      close: async () => {
        running.splice(running.indexOf(app), 1);
        await app.close();
      },
    };
  }

  // Events come from the first connector's client, as they do in production.
  const sender = await startConnector('github');

  return {
    stub,
    broker,
    engineDb: core.get<Db>(getDbToken('engine'), { strict: false }),
    userId,
    issues: stub.issues,
    credentials,
    addWorkflow(graph) {
      const id = crypto.randomUUID();
      workflows.set(id, { graph, enabled: true, enabledAt: new Date() });
      return id;
    },
    setEnabled(workflowId, enabled) {
      const workflow = workflows.get(workflowId)!;
      workflows.set(workflowId, { ...workflow, enabled, enabledAt: enabled ? new Date() : null });
    },
    async sweep() {
      // Never behind real time: a tick's expiresAt must lie ahead of the connector's clock.
      clock = Math.max(clock + POLL_INTERVAL_S * 1000, Date.now());
      return (await scheduler.sweep(new Date(clock), () => 0)).published;
    },
    connectorDb(name) {
      for (const app of running) {
        try {
          return app.get<Db>(getDbToken(`connector_${name}`), { strict: false });
        } catch {
          // Another connector's app: it has no such database.
        }
      }
      throw new Error(`no ${name} connector is running`);
    },
    async fire(workflowId, data, eventKey = crypto.randomUUID()) {
      await sender.app.get(MessagingClient).publish(CORE_QUEUES.engine, {
        id: crypto.randomUUID(),
        type: 'event.detected',
        version: 1,
        occurredAt: new Date().toISOString(),
        payload: { triggerId: workflowId, eventKey, data },
      });
    },
    startConnector,
    async peek(queue) {
      const messages = await broker.drain(queue);
      return messages.map((m) => JSON.parse(m.content.toString()) as unknown);
    },
    async stop() {
      for (const app of [...running].reverse()) await app.close();
      await core.close();
      await stub.stop();
      await broker.stop();
      await pg.stop();
    },
  };
}

export { until };
