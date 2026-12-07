# @area/db

How every stateful service and every `core` module talks to **its own** PostgreSQL database: one Drizzle connection per database, a migrate entrypoint, and the conventions around them ([ADR-0004](../../apps/docs/src/adr/0004-persistence.md), [ADR-0005](../../apps/docs/src/adr/0005-orm.md)).

To add a table, a migration or a new database, follow [HOWTOCONTRIBUTE.md › Add a table and a migration](../../HOWTOCONTRIBUTE.md#add-a-table-and-a-migration). This page is the package reference.

## Exports

| Export | What it does |
| --- | --- |
| `DbModule.forRoot({ name, envPrefix, relations? })` | Registers one database under a connection name. Wraps `DrizzleModule.forRootAsync` from `@nestjs/drizzle`, on `node-postgres`. Call it once per database. |
| `@InjectDb(name)` | Injects the database registered under `name`. |
| `getDbToken(name)` | Injection token of a database, to override it in a test module. |
| `Db`, `DbTransaction` | Types of a database and of the `tx` a transaction callback receives. |
| `dbEnv(prefix)` | Zod fragment with the runtime variables of one database, to spread into the service's config schema. |
| `migrationEnv(prefix)` | Zod fragment with the migrate job's variable for one database. |
| `runMigrations(targets, options?)` | Applies the committed migrations of each database with its owner role. |
| `urlKey`, `poolMaxKey`, `connectTimeoutKey`, `idleTimeoutKey`, `statementTimeoutKey`, `migrationUrlKey` | Variable name for a prefix, e.g. `urlKey('IDENTITY')` is `'IDENTITY_DATABASE_URL'`. |

## Registering a database

`DbModule` reads its settings through `ConfigService`, so the service must import the config module of [`@area/config`](../config/) with `dbEnv(prefix)` in its schema:

```ts
const coreEnv = z.object({ ...dbEnv('IDENTITY'), ...dbEnv('WORKFLOW') });

@Module({
  imports: [
    await createConfigModule(coreEnv),
    DbModule.forRoot({ name: 'identity', envPrefix: 'IDENTITY' }),
    DbModule.forRoot({ name: 'workflow', envPrefix: 'WORKFLOW' }),
  ],
})
export class AppModule {}
```

Each registration gets its own pool, its own URL and its own role. Connections are global in Nest: register a database in the module that owns it, and inject it only there (ADR-0006).

## Environment

Each database has its own variables, named after its prefix. A service only declares the prefixes it uses.

| Variable | Default | Read by | Meaning |
| --- | --- | --- | --- |
| `<PREFIX>_DATABASE_URL` | required | app | `postgres://` URL of the **runtime** role (`<db>_runtime`) |
| `<PREFIX>_DB_POOL_MAX` | `5` | app | Maximum open connections per replica |
| `<PREFIX>_DB_CONNECT_TIMEOUT_MS` | `5000` | app | How long a query waits for a connection before it fails |
| `<PREFIX>_DB_IDLE_TIMEOUT_MS` | `10000` | app | How long an unused connection stays open in the pool |
| `<PREFIX>_DB_STATEMENT_TIMEOUT_MS` | `30000` | app | PostgreSQL cancels a statement that runs longer |
| `<PREFIX>_MIGRATION_DATABASE_URL` | required | migrate job | `postgres://` URL of the **owner** role (`<db>_owner`) |

The app never declares `<PREFIX>_MIGRATION_DATABASE_URL`, so it never holds DDL rights. Passwords with special characters must be URL-encoded in the URLs.

### Pool size

The pool opens connections on demand, reuses them between queries, and closes them after `IDLE_TIMEOUT_MS` without use. A transaction holds its connection until it commits or rolls back. When all `POOL_MAX` connections are busy, the next query waits for one to be freed.

All databases share one instance with `max_connections = 100` (ADR-0004), so the budget is `pools × replicas × POOL_MAX < 100`. With the default of 5, `core` (6 databases) and the two connectors use 40 connections per replica. Raise the value only for a busy database. If the budget no longer fits, add PgBouncer.

### Timeouts

node-postgres waits **forever** for a connection by default. `DbModule` always sets a limit, so a query fails instead of hanging when PostgreSQL is unreachable or the pool is full:

- **Connect timeout** (client side): covers opening a new connection **and** waiting for a free one in a full pool. The query rejects with `timeout exceeded when trying to connect`.
- **Statement timeout** (server side, `statement_timeout`): PostgreSQL cancels the statement and its transaction rolls back. The query rejects with `canceling statement due to statement timeout`.

All values are milliseconds and at least 1: `0` would mean "no limit" and is refused at startup. `runMigrations` uses a fixed 10 s connect timeout and **no** statement timeout, because a migration may legitimately run long (index build, backfill).

## Queries and transactions

```ts
@Injectable()
export class UsersRepository {
  constructor(@InjectDb('identity') private readonly db: Db) {}

  create(email: string, tx: Db | DbTransaction = this.db) {
    return tx.insert(users).values({ email }).returning();
  }
}

await this.db.transaction(async (tx) => {
  await this.users.create(email, tx);
  await this.outbox.add(tx, 'user.created', { email });
});
```

- `tx` is **passed explicitly** to every method that must join the transaction. There is no implicit context (ADR-0005).
- A throw inside the callback rolls the whole transaction back.
- Values go through the query builder or the `sql` template tag, which binds them as parameters. Never put a request value into `sql.raw()`.

## Migrations

Each database keeps its `drizzle.config.ts` and its `migrations/` folder in the module that owns it, e.g. `apps/core/src/modules/identity/db/`.

| Command | When |
| --- | --- |
| `pnpm db:generate [-- --name <name>]` | After changing a schema: writes a SQL migration for each changed database. Review it and commit it. |
| `pnpm db:check` | In CI: fails if a schema changed without its committed migration. Needs no database. |
| `runMigrations([...])` | In the app's migrate entrypoint, run by its Compose `*-migrate` service before the app starts. |

```ts
// apps/core/src/migrate.ts
import { runMigrations } from '@area/db';

await runMigrations([
  { name: 'identity', envPrefix: 'IDENTITY', migrationsFolder: 'src/modules/identity/db/migrations' },
]);
```

`runMigrations` validates every URL before it touches any database, applies the databases in order, skips migrations already applied (running it twice is a no-op), and throws on the first failure so the process exits non-zero. Logs name the database and never carry a URL or a password. Migrations are forward-only: breaking changes use expand/contract over several releases (ADR-0005).

## Databases and roles

[infra/postgres/bootstrap.sh](../../infra/postgres/bootstrap.sh), run by the `db-bootstrap` Compose service on every `up`, creates each database listed in `AREA_DATABASES` with two roles:

| Role | Rights |
| --- | --- |
| `<db>_owner` | Owns the database: DDL. Used only by the migrate job. |
| `<db>_runtime` | `CONNECT` on its own database only; `SELECT`, `INSERT`, `UPDATE`, `DELETE` on the tables of schema `public`, including tables created later by `<db>_owner` (default privileges). No DDL. |

Keep tables in schema `public`: the runtime role gets no rights elsewhere.

## Tests

```sh
pnpm --filter @area/db test   # needs Docker
```

[test/db.integration.test.ts](test/db.integration.test.ts) starts the PostgreSQL image pinned in `compose.yaml` with Testcontainers and prepares it with the same `bootstrap.sh`. It checks:

- two registrations in one app reach two databases with two roles;
- a runtime role cannot open another database or run DDL;
- migrations apply with the owner role, are a no-op the second time, and exit 0 as a process without printing secrets;
- an explicit `tx` rolls back as a whole;
- a full pool fails after the connect timeout, and a long statement is cancelled.

Copy this pattern for a service's persistence tests. Business-logic unit tests may override `getDbToken(name)` instead of starting a container.
