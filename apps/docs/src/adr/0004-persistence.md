---
status: proposed
date: 2026-11-25
decision-makers: AREA team (4 members)
supersedes: —
superseded-by: —
amends: ADR-0001 (data topology)
---

# ADR-0004: Persistence engine and topology

> **Decision:** every stateful service stores its data in **PostgreSQL**. Each service owns **its own database and its own role**. For the MVP and Docker Compose, all these databases live on **one PostgreSQL instance**. Moving a service to its own instance is a configuration change, not a code change.
> **Why:** PostgreSQL covers relational data, JSON documents, deduplication and the outbox pattern with one engine. One instance keeps operations simple for a 4-person team, while separate databases keep the service boundaries of ADR-0001.

## Context

[ADR-0001](0001-service-granularity.md) gives each stateful service its own data. [ADR-0002](0002-backend-framework.md) writes the services in NestJS / TypeScript. We now need to decide **which database engine** they use and **how databases are deployed**.

What the services store:

| Service          | Data                                                        | Shape                     |
| ---------------- | ----------------------------------------------------------- | ------------------------- |
| `identity`       | Users, local credentials (hashed), linked OIDC identities   | Relational                |
| `credentials`    | OAuth2 tokens (encrypted), expiry, scopes                   | Relational                |
| `workflow`       | Workflows, nodes, edges, node parameters                    | Relational + JSON         |
| `hook-scheduler` | Next poll time per trigger                                  | Relational                |
| `connector-*`    | Already-seen event keys (deduplication), cursors           | Key + unique constraint   |
| `engine`         | In-progress runs, suspended runs (AI-REVIEW)                | Relational + JSON         |
| `run-records`    | Immutable execution records (SYS-OBS), retention (SEC-GDPR) | Append-only + JSON        |

`gateway` and `catalog` are stateless: `catalog` is rebuilt from the manifests connectors send at startup.

The team notes (Notion, AREA › Architecture) already point to **PostgreSQL** and to **one host with separate databases** for the MVP, "with an explanation of how to scale to one host per service". No database spike is recorded.

## Decision drivers

1. **Integrity**: users, identities, tokens and workflows reference each other inside a service. Foreign keys and transactions prevent orphans.
2. **Flexible payloads**: node parameters and run outputs differ per connector and must be stored without a schema change per connector.
3. **Exactly-once effects**: hooks must not process the same event twice (deduplication), and a state change and its outgoing message must not diverge (outbox pattern, ADR-0001).
4. **Operability**: backups, metrics, health checks and Kubernetes deployment are documented and tooled.
5. **Footprint and simplicity**: the stack must run with Docker Compose on a laptop and on the demo cluster.

## Engine: options compared

|                          | **PostgreSQL** | MySQL / MariaDB | MongoDB         | SQLite per service |
| :----------------------- | :------------- | :-------------- | :-------------- | :----------------- |
| 1. Integrity             | 🟢 **Yes**     | 🟢 Yes          | 🟡 Partial      | 🟢 Yes             |
| 2. Flexible payloads     | 🟢 **JSONB, indexed** | 🟡 JSON, weaker indexing | 🟢 Native | 🟡 JSON1          |
| 3. Dedup + outbox        | 🟢 **Yes**     | 🟢 Yes          | 🟡 Needs replica set for transactions | 🟢 Yes |
| 4. Operability           | 🟢 **Yes**     | 🟢 Yes          | 🟢 Yes          | 🔴 No (file on a volume) |
| 5. Multiple replicas     | 🟢 **Yes**     | 🟢 Yes          | 🟢 Yes          | 🔴 One writer only |

- **PostgreSQL**: relational integrity and indexed JSONB in one engine. `INSERT … ON CONFLICT DO NOTHING` on a unique key gives deduplication for free. `SELECT … FOR UPDATE SKIP LOCKED` makes the outbox relay safe with several replicas. Supported by every NestJS ORM.
- **MySQL / MariaDB**: equivalent for relational data, weaker for querying JSON payloads. No reason to prefer it.
- **MongoDB**: good fit for payloads, but users ↔ identities ↔ tokens are relational, and multi-document transactions (needed by the outbox) require a replica set even in development.
- **SQLite**: zero operations, but a file cannot be shared by several replicas, which breaks SYS-K8S ("multiple server replicas survive a pod deletion").

### Weighted decision matrix

Scores go from 1 (poor) to 5 (best). Weights come from the decision drivers: **3** = must-have, **2** = important, **1** = nice to have. **Total = Σ (weight × score)**. The last row recomputes with every weight at 1, to check the result does not depend on the weights we chose.

Scoring rubric:

| Criterion                         | Weight | 1 means                                                        | 3 means                                                                                        | 5 means                                                                             |
| :-------------------------------- | :----: | :------------------------------------------------------------- | :--------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------- |
| 1. Integrity                      | 3      | No foreign keys or multi-row transactions                      | Foreign keys or transactions only on some setups                                               | Foreign keys, constraints and ACID transactions enforced by default                 |
| 2. Dedup + outbox                 | 3      | No atomic insert-if-absent or row claiming                     | Unique-constraint dedup with caveats (single writer, lax error handling, replica set required) | `ON CONFLICT DO NOTHING` on a named constraint and `SKIP LOCKED` in one transaction |
| 3. Flexible payloads              | 2      | No JSON type                                                   | JSON stored but indexable only by workaround, or not at all                                    | Indexable binary JSON or native documents                                           |
| 4. Operability                    | 2      | No server: backup is a file copy, no roles, no metrics tooling | Server with part of the standard tooling                                                       | Standard tooling for backup, restore, metrics and Kubernetes                        |
| 5. Multiple replicas              | 2      | Single process on one host                                     | Several replicas need extra setup                                                              | Several service replicas share one database over the network                        |
| 6. Footprint                      | 1      | Needs several containers to run correctly                      | One server container                                                                           | Embedded in the process, no container                                               |
| 7. Access isolation (role per DB) | 1      | No users or roles, only file permissions                       | Users without per-database grants                                                              | A role per database with its own grants                                             |

| Criterion                         | Weight | **PostgreSQL** | MySQL / MariaDB | MongoDB | SQLite |
| :-------------------------------- | :----: | :------------: | :-------------: | :-----: | :----: |
| 1. Integrity                      | 3      | **5**          | 5               | 2       | 4      |
| 2. Dedup + outbox                 | 3      | **5**          | 4               | 2       | 3      |
| 3. Flexible payloads              | 2      | **5**          | 3               | 5       | 3      |
| 4. Operability                    | 2      | **5**          | 5               | 4       | 1      |
| 5. Multiple replicas              | 2      | **5**          | 5               | 5       | 1      |
| 6. Footprint                      | 1      | **4**          | 4               | 3       | 5      |
| 7. Access isolation (role per DB) | 1      | **5**          | 5               | 4       | 1      |
| **Weighted total** (max 70)       |        | **69**         | 62              | 47      | 37     |
| Equal weights (max 35)            |        | **34**         | 31              | 25      | 18     |

Score notes:

- **Flexible payloads**: PostgreSQL `JSONB` is stored binary and indexable with GIN. MySQL `JSON` can only be indexed through generated columns, one per path. MongoDB is document-native. SQLite's JSON functions have no index of their own.
- **Dedup + outbox**: MySQL 8 has `SKIP LOCKED` and `INSERT IGNORE`, but `INSERT IGNORE` also silences other errors (truncation, bad values), so dedup is less precise than `ON CONFLICT DO NOTHING` on a named constraint. MongoDB needs a replica set for multi-document transactions. SQLite allows one writer at a time.
- **Integrity**: SQLite enforces foreign keys only when `PRAGMA foreign_keys = ON` is set on each connection (4). MongoDB has no foreign keys (2).
- **Access isolation**: SQLite has no users or roles, only file permissions.
- **Operability**: PostgreSQL and MySQL have standard backup, metrics and Kubernetes tooling (5); SQLite has none beyond copying the file (1).
- **Multiple replicas**: PostgreSQL, MySQL and MongoDB serve several service replicas over the network; SQLite is a file for one process on one host (1).
- **Footprint**: SQLite runs in the process with no container (5); MongoDB needs a replica set for transactions, which adds containers (3).

**Limit of this result**: PostgreSQL leads MySQL by 7 points, on flexible payloads (+4) and dedup + outbox (+3), the core of the workflow engine and hooks. No single weight change from 3 to 1 on any criterion makes another option win, and equal weights agree (34 to 31).


## Topology: options compared

|                              | Shared DB, schema per service | **One instance, DB per service** | Instance per service (ADR-0001) |
| :--------------------------- | :---------------------------- | :------------------------------- | :------------------------------ |
| Boundary between services    | 🟡 Schemas, easy to cross     | 🟢 **Separate DBs and roles**    | 🟢 Separate servers             |
| Failure isolation (instance) | 🔴 No                         | 🔴 **No**                        | 🟢 Yes                          |
| Failure isolation (one DB: bad migration, lock, full table) | 🔴 No | 🟢 **Yes**            | 🟢 Yes                          |
| Containers to run            | 1                             | **1**                            | ~7                              |
| Backup / monitoring          | 1 target                      | **1 target**                     | ~7 targets                      |
| Move to the next column      | Code change                   | **Config + dump/restore**        | —                               |
| Access isolation (least privilege) | 🟡 Schema grants, easy to get wrong | 🟢 **Role can only connect to its own DB** | 🟢 Separate servers and credentials |

**One instance, one database per service** is chosen for the MVP and Docker Compose. It keeps the boundaries of ADR-0001 strict (a service cannot even connect to another service's database) and costs one container. The instance is a single point of failure: this is the accepted trade-off.

## Decision

### Rules

| Topic         | Rule                                                                                                                                              |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ownership     | One database and one role per stateful service. `CONNECT` is revoked from `PUBLIC`: a role can only open its own database.                       |
| Configuration | Each service receives only its own `DATABASE_URL`. No service knows the instance is shared.                                                       |
| Cross-service | No query crosses databases (no `dblink`, no foreign data wrapper). Services exchange data through the API or the broker only (ADR-0001).          |
| Migrations    | Owned by the service, versioned in its folder (in `core`, in the module that owns the database), run as a step before the service starts. A failed migration stops only that service. |
| Payloads      | Connector-specific data (node parameters, run inputs and outputs) is stored as `JSONB`. Columns the code filters on are real columns.             |
| Deduplication | Each connector stores `(trigger_id, event_key)` with a unique constraint. Inserting an existing key is a no-op, so the event is not re-emitted.   |
| Outbox        | A state change and its outgoing message are written in the same transaction. A relay publishes pending rows using `SKIP LOCKED`.                  |
| Tokens        | `credentials` encrypts tokens in the application with an authenticated cipher. The key is never stored in PostgreSQL (SEC-CRYPTO).              |
| Run records   | Append-only. A scheduled job deletes records past the configured retention (SEC-GDPR).                                                            |
| Connections   | Pool size per replica is set by configuration. `services × replicas × pool` must stay below `max_connections`. Add PgBouncer if it does not.     |

### When to split a database onto its own instance

A service moves to a dedicated instance when one of these is observed:

- its load slows down other services' queries (likely first: `run-records`, then `connector-*`);
- its availability requirement differs (e.g. `identity` must stay up during maintenance of the others);
- the instance cannot be sized to fit everything.

Procedure: start a new instance, dump and restore that service's database, change its `DATABASE_URL`. No code change.

### Deployment

| Environment    | PostgreSQL                                                                                   |
| -------------- | -------------------------------------------------------------------------------------------- |
| Docker Compose | Official `postgres` image, one container. A one-shot `db-bootstrap` service ([infra/postgres/bootstrap.sh](https://github.com/Matt4401/area/blob/main/infra/postgres/bootstrap.sh)) creates, on every `up`, one database and two roles (owner, runtime) per service. Idempotent, unlike an `initdb.d` script that only runs on an empty volume |
| Kubernetes     | One PostgreSQL deployment with a persistent volume (operator choice left to SYS-K8S work)     |

The ORM / query layer is a separate decision (next ADR).

## Security

The most sensitive data in AREA lives here: password hashes in `identity` and **OAuth tokens that let us act in users' third-party accounts** in `credentials`. The topology is chosen so that one leaked database credential exposes one service's data, and so that a full database dump does not expose usable tokens.

| Aspect          | Content |
| --------------- | ------- |
| Attack surface  | One PostgreSQL instance, reachable only from inside the cluster / Compose network. Never published on a host port outside development. |
| What we get     | **Least privilege by design**: one role per service, `CONNECT` revoked from `PUBLIC`, so a role can only open its own database (Rules › Ownership). A leaked `workflow` password does not reach `credentials`. |
| What we must do | **Tokens encrypted in the application** with an authenticated cipher (AES-256-GCM): tampering is detected on decrypt. The key comes from the environment / a Kubernetes Secret, never from the repository or the database, and each row stores a key id so the key can be rotated (SEC-CRYPTO). **Passwords** hashed with a slow algorithm (Argon2id or bcrypt), never encrypted. **Runtime roles** have no DDL rights; migrations run with a separate owner role (see [ADR-0005](0005-orm.md)). **TLS** between services and PostgreSQL when they are on different hosts. **Backups** contain encrypted tokens only, and the encryption key is never stored with them. **Retention**: run records are deleted after the configured period, and deleting an account deletes its rows and revokes its tokens (SEC-GDPR). |
| Residual risks  | The shared instance has one superuser: whoever holds it reads every database (but still not the token key). Data inside a JSONB payload (e.g. a run output with an email body) is not encrypted; it is protected by roles and retention only. On Compose, traffic to PostgreSQL is not encrypted. |
| Related features | SEC-CRYPTO, SEC-GDPR, SYS-BACKUP. |

## Consequences

**Good**

- One engine to learn, back up, monitor and secure.
- Service boundaries are enforced by the database itself (roles), not only by convention.
- Deduplication and outbox rely on built-in features, not custom locking.
- The path to one instance per service is documented and cheap.

**Bad**

- **The instance is a single point of failure.** If it goes down, every stateful service is unhealthy. Mitigations: health checks, automatic restart, backups. Work on the execution path is held by the broker and resumes after recovery.
- One noisy service can slow the others until it is split out.
- Connection count grows with replicas and must be watched.
- JSONB payloads are not checked by the database. Their shape is checked by the code (contracts from ADR-0002).

## Confirmation

- [x] **Isolation**: with `workflow`'s credentials, connecting to `identity`'s database is refused. Proven by `packages/db` database tests (`pnpm test:db`) and `pnpm compose:smoke` (#55).
- [ ] **Split**: move one service to a second instance by changing only its `DATABASE_URL` after dump/restore; its tests still pass.
- [ ] **Deduplication**: the same third-party event delivered twice creates one row and starts one run.
- [ ] **Outbox**: kill a service between the commit and the publish; the message is published exactly once after restart.
- [ ] **Instance failure**: stop PostgreSQL during a run; services report unhealthy, then recover after restart with no lost or duplicated run.
- [ ] **Connections**: the full stack at its maximum replica count stays below `max_connections`.
- [ ] **Token at rest**: a `SELECT` on `credentials`' token table returns ciphertext only; changing one byte of it makes decryption fail with an integrity error.
- [x] **No DDL at runtime**: with a service's runtime role, `DROP TABLE` or `ALTER TABLE` is refused. Proven by `packages/db` database tests (`pnpm test:db`) (#55).

## Related

- [ADR-0001: Service granularity](0001-service-granularity.md). This ADR amends its "one database per service" rule: databases stay separate, but share one instance for now.
- [ADR-0002: Back-end framework](0002-backend-framework.md).
- Team notes: Notion, AREA › Architecture.
- Next ADRs: ADR-0005 ORM / query layer, broker.
- Requirements: [CLAUDE.md](https://github.com/Matt4401/area/blob/main/CLAUDE.md).
