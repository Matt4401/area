// The stack of the acceptance scenarios: a real PostgreSQL and RabbitMQ (Testcontainers), the
// engine of core and two connectors in this process. Third parties are one local HTTP stub.
import 'reflect-metadata';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { Controller, type DynamicModule, type INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Payload } from '@nestjs/microservices';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { createConfigModule } from '@area/config';
import {
  type ConnectorOptions,
  connectorBaseEnv,
  connectorQueue,
  createConnectorApp,
  handleReactionJob,
  ReactionError,
} from '@area/connector-kit';
import type { KeyValues, Message, WorkflowGraph } from '@area/contracts';
import { DbModule, dbEnv, type Db, getDbToken, InjectDb, runMigrations } from '@area/db';
import {
  brokerEnv,
  CORE_QUEUES,
  consumeQueues,
  MessagingClient,
  MessagingModule,
  OnMessage,
  OutboxModule,
} from '@area/messaging';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { z } from 'zod';
// The engine is core's own code: the scenarios run it as it is, minus the modules it only reads.
import { EngineConsumer } from '../../core/src/modules/engine/engine.consumer.ts';
import { EngineRepository } from '../../core/src/modules/engine/engine.repository.ts';
import { EngineService } from '../../core/src/modules/engine/engine.service.ts';
import { WorkflowReader } from '../../core/src/modules/workflow/workflow.reader.ts';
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
  reset(): void;
  stop(): Promise<void>;
}

async function startStub(): Promise<Stub> {
  const stub: Stub = {
    url: '',
    calls: [],
    reply: () => ({ status: 200, body: {} }),
    reset() {
      stub.calls.length = 0;
      stub.reply = () => ({ status: 200, body: {} });
    },
    stop: () => new Promise((resolve) => server.close(() => resolve())),
  };
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const path = req.url!.slice(1);
      const body: unknown = JSON.parse(Buffer.concat(chunks).toString() || 'null');
      const nth = stub.calls.filter((c) => c.path === path).length + 1;
      stub.calls.push({ path, body });
      const { status, body: answer } = stub.reply(path, body, nth);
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

export interface Stack {
  readonly stub: Stub;
  readonly broker: TestBroker;
  /** The engine's database. */
  readonly engineDb: Db;
  /** Registers a workflow the engine may run; returns its id (the trigger id, MVP). */
  addWorkflow(graph: WorkflowGraph): string;
  /** Sends an `event.detected` message, as a connector's trigger would. */
  fire(workflowId: string, data: KeyValues, eventKey?: string): Promise<void>;
  startConnector(
    name: (typeof CONNECTORS)[number],
    hooks?: ConnectorHooks,
  ): Promise<RunningConnector>;
  /** Takes every message out of a queue (one without a consumer, such as a dead-letter queue). */
  peek(queue: string): Promise<unknown[]>;
  stop(): Promise<void>;
}

/** The reactions of a connector: one POST to the stub per job; HTTP errors are classified. */
function jobsModule(name: string, stub: Stub, hooks: ConnectorHooks, dbName: string) {
  @Controller()
  class Jobs {
    constructor(@InjectDb(dbName) private readonly database: Db) {}

    @OnMessage(connectorQueue(name), 'reaction.job.v1')
    onReactionJob(@Payload() message: Message<'reaction.job.v1'>): Promise<void> {
      return handleReactionJob(this.database, message.payload, async (job) => {
        if (!job.reaction.startsWith(`${name}.`)) {
          throw new ReactionError('unknown_reaction', `${job.reaction} is not offered here`);
        }
        const res = await fetch(`${stub.url}/${job.reaction}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(job.params),
        });
        if (!res.ok)
          throw Object.assign(new Error(`stub answered ${res.status}`), { status: res.status });
        await hooks.afterEffect?.(job);
        return (await res.json()) as KeyValues;
      });
    }
  }
  @Module({ controllers: [Jobs] })
  class JobsModule {}
  return JobsModule;
}

@Module({})
class CoreTestModule {}

export async function startStack(): Promise<Stack> {
  const pg: StartedPostgreSqlContainer = await new PostgreSqlContainer(PG_IMAGE).start();
  const broker = await startBroker({
    user: 'area',
    password: PASSWORD,
    queues: [CORE_QUEUES.engine, ...CONNECTORS.map(connectorQueue)],
    retryDelaysMs: RETRY_DELAYS_MS,
  });
  const stub = await startStub();
  const brokerUrl = broker.url('area', PASSWORD);

  const databases = ['engine', ...CONNECTORS.map((c) => `connector_${c}`)];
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
      ...CONNECTORS.map((c) => ({
        name: `connector_${c}`,
        envPrefix: prefixOf(c),
        migrationsFolder: connectorMigrations,
      })),
    ],
    {
      env: Object.fromEntries([
        ['ENGINE_MIGRATION_DATABASE_URL', urlOf('engine')],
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

  // The workflow module is not part of these scenarios: the engine reads workflows from this map.
  const workflows = new Map<string, WorkflowGraph>();
  const userId = crypto.randomUUID();
  const reader = {
    trigger: async (id: string) => {
      const graph = workflows.get(id);
      return graph && { workflowId: id, userId, enabled: true, version: 1, graph };
    },
  };

  const coreEnv = z.object({
    ...dbEnv('ENGINE'),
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
      MessagingModule.forRoot({ envPrefix: 'CORE' }),
      OutboxModule.forRoot({ db: 'engine' }),
    ],
    controllers: [EngineConsumer],
    providers: [EngineRepository, EngineService, { provide: WorkflowReader, useValue: reader }],
  };
  const core = await NestFactory.create(coreModule, new FastifyAdapter(), {
    logger: false,
    abortOnError: false,
  });
  consumeQueues(core, 'CORE', [{ queue: CORE_QUEUES.engine }]);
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
        auth: { type: 'none' },
        actions: [],
        reactions: [],
      },
      env: connectorEnv(db.envPrefix),
      db,
      imports: [jobsModule(name, stub, hooks, db.name)],
      config: { ignoreEnvFile: true },
    };
    const app = await createConnectorApp(options);
    await app.startAllMicroservices();
    await app.init();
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
    addWorkflow(graph) {
      const id = crypto.randomUUID();
      workflows.set(id, graph);
      return id;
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
