import type { DynamicModule } from '@nestjs/common';
import { ConfigService } from '@area/config';
import { DrizzleModule, getDrizzleToken, InjectDrizzle } from '@nestjs/drizzle';
import type { AnyRelations, EmptyRelations } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import {
  connectTimeoutKey,
  type DbEnvPrefix,
  idleTimeoutKey,
  poolMaxKey,
  statementTimeoutKey,
  urlKey,
} from './env.ts';

/** A database registered by {@link DbModule}. Pass `tx` explicitly to join a transaction (ADR-0005). */
export type Db<TRelations extends AnyRelations = EmptyRelations> = NodePgDatabase<TRelations>;

/** A transaction opened with `db.transaction(async (tx) => …)`. */
export type DbTransaction<TRelations extends AnyRelations = EmptyRelations> = Parameters<
  Parameters<Db<TRelations>['transaction']>[0]
>[0];

export interface DbModuleOptions<TRelations extends AnyRelations = EmptyRelations> {
  /** Connection name, used by `@InjectDb(name)`. One per database, e.g. `identity`. */
  readonly name: string;
  /** Reads `<envPrefix>_DATABASE_URL` and the `<envPrefix>_DB_*` settings (see `dbEnv`). */
  readonly envPrefix: DbEnvPrefix;
  /** Drizzle relations (`defineRelations`) for the relational query API. */
  readonly relations?: TRelations;
}

/**
 * Registers one PostgreSQL database, once per database (ADR-0004, ADR-0005).
 * Needs the service's config module (`createConfigModule` from `@area/config`)
 * with `dbEnv(envPrefix)` in its schema.
 *
 * ```ts
 * @Module({ imports: [DbModule.forRoot({ name: 'identity', envPrefix: 'IDENTITY' })] })
 * export class IdentityModule {}
 *
 * constructor(@InjectDb('identity') private readonly db: Db) {}
 * ```
 */
export class DbModule {
  static forRoot<TRelations extends AnyRelations = EmptyRelations>(
    options: DbModuleOptions<TRelations>,
  ): DynamicModule {
    const { name, envPrefix, relations } = options;
    return DrizzleModule.forRootAsync({
      name,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        drizzle,
        connection: {
          connectionString: config.getOrThrow<string>(urlKey(envPrefix)),
          max: config.getOrThrow<number>(poolMaxKey(envPrefix)),
          // Fail instead of waiting forever for a connection (pg's default is 0:
          // no limit), whether PostgreSQL is unreachable or the pool is full.
          connectionTimeoutMillis: config.getOrThrow<number>(connectTimeoutKey(envPrefix)),
          idleTimeoutMillis: config.getOrThrow<number>(idleTimeoutKey(envPrefix)),
          // Server side: PostgreSQL cancels a statement that runs longer.
          statement_timeout: config.getOrThrow<number>(statementTimeoutKey(envPrefix)),
          application_name: name,
        },
        ...(relations ? { relations } : {}),
      }),
    });
  }
}

/** Injects the database registered by `DbModule.forRoot({ name })`. */
export const InjectDb = (name: string) => InjectDrizzle(name);

/** Injection token of a database, e.g. to override it in a test module. */
export const getDbToken = (name: string) => getDrizzleToken(name);
