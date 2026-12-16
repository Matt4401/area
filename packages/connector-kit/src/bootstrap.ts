import 'reflect-metadata';
import { type DynamicModule, Logger, type LogLevel, Module } from '@nestjs/common';
import { DiscoveryModule, NestFactory } from '@nestjs/core';
import { TerminusModule } from '@nestjs/terminus';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { ConfigService, createConfigModule, type ServiceConfigOptions } from '@area/config';
import { type ConnectorManifest, connectorManifest } from '@area/contracts';
import { DbModule, type DbModuleOptions, getDbToken } from '@area/db';
import { DbHealthIndicator } from '@area/db/health';
import {
  BrokerHealthIndicator,
  brokerEnv,
  CORE_QUEUES,
  connectorQueue,
  consumeQueues,
  MessagingClient,
  MessagingModule,
  OutboxModule,
} from '@area/messaging';
import type { ConnectorEnvSchema } from './env.ts';
import { CONNECTOR_DB, HealthController } from './health.controller.ts';
import { Heartbeat } from './heartbeat.ts';
import { CONNECTOR_DB_CLIENT, CONNECTOR_MANIFEST } from './manifest.token.ts';
import { NodeRegistry, NodeRunner, nodesController } from './nodes.ts';
import { OptionsRegistry, optionsController } from './options.ts';
import { TokenClient } from './token.client.ts';

/**
 * The connector's own database (ADR-0004): `name` is the `@InjectDb(name)`
 * connection, `envPrefix` the prefix of its variables (`dbEnv(envPrefix)` must
 * be in `env`). The same prefix names its broker URL, `<envPrefix>_BROKER_URL`,
 * which the kit adds to `env` itself.
 */
export type ConnectorDb = DbModuleOptions;

export interface ConnectorOptions {
  /** What the connector offers. Validated at boot: an invalid manifest stops the startup. */
  readonly manifest: ConnectorManifest;
  /** The connector's environment schema, built from `connectorBaseEnv`. */
  readonly env: ConnectorEnvSchema;
  /** The connector's database, registered with `DbModule.forRoot`. */
  readonly db: ConnectorDb;
  /** Connector-specific Nest modules, with the handlers of every Action and REAction. */
  readonly imports?: DynamicModule['imports'];
  /** Passed to the config module (e.g. `ignoreEnvFile` in tests). */
  readonly config?: ServiceConfigOptions;
}

const LEVELS: readonly LogLevel[] = ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'];

@Module({})
class ConnectorAppModule {}

/**
 * Builds the connector's Nest application without listening. Rejects if the
 * manifest or the environment is invalid. Used by `bootstrapConnector` and by tests.
 */
export async function createConnectorApp(
  options: ConnectorOptions,
): Promise<NestFastifyApplication> {
  const manifest = connectorManifest.parse(options.manifest);
  const { envPrefix } = options.db;
  const root: DynamicModule = {
    module: ConnectorAppModule,
    global: true,
    imports: [
      await createConfigModule(options.env.extend(brokerEnv(envPrefix)), options.config),
      DbModule.forRoot(options.db),
      // ADR-0008: talks to core through RabbitMQ only; its outbox is in its own database.
      MessagingModule.forRoot({ envPrefix }),
      OutboxModule.forRoot({ db: options.db.name }),
      // Finds the @ActionHandler, @ReactionHandler, @NodeGuard and @OptionsFor providers of the
      // connector's own modules (#264, #170).
      DiscoveryModule,
      // SYS-HEALTH: each indicator logs why it is down, so no Terminus logger.
      TerminusModule.forRoot({ logger: false }),
      ...(options.imports ?? []),
    ],
    controllers: [
      HealthController,
      nodesController(connectorQueue(manifest.name)),
      optionsController(connectorQueue(manifest.name)),
    ],
    providers: [
      { provide: CONNECTOR_MANIFEST, useValue: manifest },
      { provide: CONNECTOR_DB, useValue: options.db.name },
      { provide: CONNECTOR_DB_CLIENT, useExisting: getDbToken(options.db.name) },
      DbHealthIndicator,
      BrokerHealthIndicator,
      TokenClient,
      Heartbeat,
      OptionsRegistry,
      NodeRegistry,
      NodeRunner,
    ],
    exports: [CONNECTOR_MANIFEST, TokenClient],
  };
  const app = await NestFactory.create<NestFastifyApplication>(root, new FastifyAdapter(), {
    abortOnError: false,
    bufferLogs: true,
  });
  const level = app.get(ConfigService).get<LogLevel>('LOG_LEVEL') ?? 'log';
  app.useLogger(LEVELS.slice(0, LEVELS.indexOf(level) + 1));
  app.flushLogs();
  app.enableShutdownHooks();
  consumeQueues(app, envPrefix, [{ queue: connectorQueue(manifest.name) }]);
  return app;
}

/**
 * The whole `main.ts` of a connector: builds the app, listens on `PORT`, then
 * consumes its queue `connector.<name>` and publishes its manifest to
 * `catalog`. HTTP comes first, so `/health` answers 503 while the broker is
 * not reachable yet.
 */
export async function bootstrapConnector(
  options: ConnectorOptions,
): Promise<NestFastifyApplication> {
  const app = await createConnectorApp(options);
  const logger = new Logger('Connector');
  const { name } = options.manifest;
  const port = app.get(ConfigService).get<number>('PORT') ?? 3000;
  await app.listen(port, '0.0.0.0');
  logger.log(`connector ${name} listening on port ${port}`);

  await app.startAllMicroservices();
  await app.get(MessagingClient).publish(CORE_QUEUES.catalog, {
    id: crypto.randomUUID(),
    type: 'manifest',
    version: 1,
    occurredAt: new Date().toISOString(),
    payload: app.get<ConnectorManifest>(CONNECTOR_MANIFEST),
  });
  app.get(Heartbeat).start();
  logger.log(`connector ${name} ready: consuming ${connectorQueue(name)}, manifest published`);
  return app;
}
