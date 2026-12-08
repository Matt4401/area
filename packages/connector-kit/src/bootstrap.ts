import 'reflect-metadata';
import { type DynamicModule, Logger, type LogLevel, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { ConfigService, createConfigModule, type ServiceConfigOptions } from '@area/config';
import { type ConnectorManifest, connectorManifest } from '@area/contracts';
import { DbModule, type DbModuleOptions } from '@area/db';
import type { ConnectorEnvSchema } from './env.ts';
import { HealthController } from './health.controller.ts';

/** Injection token of the connector's validated manifest. */
export const CONNECTOR_MANIFEST = Symbol('CONNECTOR_MANIFEST');

/**
 * The connector's own database (ADR-0004): `name` is the `@InjectDb(name)`
 * connection, `envPrefix` the prefix of its variables (`dbEnv(envPrefix)` must
 * be in `env`).
 */
export type ConnectorDb = DbModuleOptions;

export interface ConnectorOptions {
  /** What the connector offers. Validated at boot: an invalid manifest stops the startup. */
  readonly manifest: ConnectorManifest;
  /** The connector's environment schema, built from `connectorBaseEnv`. */
  readonly env: ConnectorEnvSchema;
  /** The connector's database, registered with `DbModule.forRoot`. */
  readonly db: ConnectorDb;
  /** Connector-specific Nest modules. */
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
  const root: DynamicModule = {
    module: ConnectorAppModule,
    imports: [
      await createConfigModule(options.env, options.config),
      DbModule.forRoot(options.db),
      ...(options.imports ?? []),
    ],
    controllers: [HealthController],
    providers: [{ provide: CONNECTOR_MANIFEST, useValue: manifest }],
    exports: [CONNECTOR_MANIFEST],
  };
  const app = await NestFactory.create<NestFastifyApplication>(root, new FastifyAdapter(), {
    abortOnError: false,
    bufferLogs: true,
  });
  const level = app.get(ConfigService).get<LogLevel>('LOG_LEVEL') ?? 'log';
  app.useLogger(LEVELS.slice(0, LEVELS.indexOf(level) + 1));
  app.flushLogs();
  app.enableShutdownHooks();
  return app;
}

/** The whole `main.ts` of a connector: builds the app and listens on `PORT`. */
export async function bootstrapConnector(
  options: ConnectorOptions,
): Promise<NestFastifyApplication> {
  const app = await createConnectorApp(options);
  const port = app.get(ConfigService).get<number>('PORT') ?? 3000;
  await app.listen(port, '0.0.0.0');
  new Logger('Connector').log(`connector ${options.manifest.name} ready on port ${port}`);
  return app;
}
