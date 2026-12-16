# MVP scope

What the AREA MVP (week 4) delivers, how it is built, and how each claim can be checked. The full common base is in [Requirements](requirements). Decisions are recorded in [ADRs](adr/); this page links to them instead of repeating them.

## At a glance

| Area            | MVP                                                                                     |
| --------------- | --------------------------------------------------------------------------------------- |
| Services        | `core` + one microservice per connector ([ADR-0006](adr/0006-mvp-service-split.md))    |
| Connectors      | **GitHub** (OAuth2) and **Discord** (OAuth2 and one bot), for an SME target ([ADR-0009](adr/0009-target-customer.md), [why these two](adr/0006-mvp-service-split.md#mvp-connectors)) |
| Messaging       | **RabbitMQ** between `core` and connectors                                              |
| Data            | **PostgreSQL**, one database and role per module and per connector, one instance ([ADR-0004](adr/0004-persistence.md)) |
| ORM             | **Drizzle** (v1 RC, pinned) on `node-postgres`, via a shared `DbModule` ([ADR-0005](adr/0005-orm.md)) |
| Back end        | NestJS / TypeScript ([ADR-0002](adr/0002-backend-framework.md))                         |
| Web             | Vue 3, full flow including the Builder ([ADR-0003](adr/0003-frontend-framework.md))     |
| Mobile          | Android (Jetpack Compose), minimal                                                      |
| Languages       | French and English, web and mobile                                                      |
| Run             | **Docker Compose** only. Kubernetes comes after the MVP.                                |
| Features shown  | ENG-EXT, ENG-ASYNC, ENG-RETRY, SYS-HEALTH, ENG-ADR                                      |

## Architecture

```mermaid
flowchart LR
  Web[Web] --> Core
  Mobile[Android] --> Core
  subgraph Core[core]
    GW[gateway] --- ID[identity]
    GW --- CR[credentials]
    GW --- WF[workflow]
    GW --- CAT[catalog]
    SCH[scheduler] --- EN[engine]
  end
  Core <-- RabbitMQ --> GH[connector-github]
  Core <-- RabbitMQ --> DC[connector-discord]
  ID & CR & WF & EN --> PG[(PostgreSQL<br/>one DB per module)]
  GH & DC --> PG
```

`core` is one NestJS app made of modules that never share a database. Connectors are separate NestJS apps. **Every exchange between `core` and a connector goes through RabbitMQ.** This is what lets `core` be split later without touching connectors (see [ADR-0006](adr/0006-mvp-service-split.md)).

### Message flows

| Flow           | From → to                   | Pattern                | Content                                     |
| -------------- | --------------------------- | ---------------------- | ------------------------------------------- |
| Manifest       | connector → `catalog`       | Event, at startup      | Service, its Actions and REActions with their parameters and outputs ([reference](reference/about-json.md)) |
| Heartbeat      | connector → `catalog`       | Event, every 30 s      | Service name and version, for its availability |
| Poll tick      | `scheduler` → connector     | Command, never retried | Trigger id, user id, Action, parameters, `enabledAt`, `expiresAt` (the cursor stays in the connector, [ADR-0025](adr/0025-hooks-polling-and-event-identification.md)) |
| Event detected | connector → `engine`        | Event                  | Trigger id, event key, published keys       |
| Reaction job   | `engine` → connector        | Command, acked         | Run id, node id, user id, REAction, resolved parameters |
| Job result     | connector → `engine`        | Event                  | Run id, node id, status, published keys or error code |
| Token request  | connector → `credentials`   | RPC (request / reply)  | User id, service → short-lived access token |
| Token rejected | connector → `credentials`   | Event                  | User id, service, after a 401: `credentials` refreshes, and marks the connection `revoked` if the grant is gone |

Each consuming module has its own queue (`core.catalog`, `core.engine`, `core.credentials`, `connector.<name>`), with retry queues and a bounded dead-letter queue. Messages are versioned envelopes validated against `contracts`; they carry the data their consumer needs. Access tokens are **never** put in a persisted message or a dead-letter queue: connectors ask for them at the moment they act. Topology, provisioning and rules: [ADR-0008](adr/0008-message-broker.md). Schemas, one per pattern (`poll.tick.v1`, …): [`packages/contracts/src/messages`](https://github.com/Matt4401/area/tree/main/packages/contracts/src/messages).

Messages that follow a database change (event detected, job result, reaction job) are written to an **outbox table in the same transaction** as the change, then published by a relay that reads the outbox with `FOR UPDATE SKIP LOCKED` ([ADR-0005](adr/0005-orm.md)). A crash between the commit and the publish loses nothing, and consumers skip a message they already processed (inbox).

## Data and migrations

| Owner               | Databases                                         |
| ------------------- | ------------------------------------------------- |
| `core`              | `identity`, `credentials`, `workflow`, `engine`   |
| `connector-github`  | `connector_github` (dedup keys, cursors, outbox)  |
| `connector-discord` | `connector_discord` (cursors, completed jobs, outbox) |

- Each module's Drizzle schema is **private** to it. Message contracts and API DTOs live in the shared `contracts` package, never derived from row types.
- `drizzle-kit generate` produces SQL migrations that are **committed and reviewed**. `push` is only for a developer's local database.
- Migrations run in a **one-shot Compose service per owner** (`core-migrate`, `connector-github-migrate`, `connector-discord-migrate`) before the app starts. Apps wait with `depends_on: condition: service_completed_successfully`. Never on app startup.
- Migrations are **forward-only**.
- Workflow graphs are stored as typed JSONB (`jsonb().$type<WorkflowGraph>()`).

## Users and authentication

| Capability                 | Web | Mobile | Notes                                                            |
| -------------------------- | :-: | :----: | ---------------------------------------------------------------- |
| Register (local)           | ✅  | —      | Username, email, password (hashed)                               |
| Confirm account by email   | ✅  | —      | Real SMTP provider; credentials only from environment variables |
| Log in (local)             | ✅  | ✅     |                                                                  |
| Log in with Google (OIDC)  | ✅  | ✅     | Mobile uses Credential Manager; `core` verifies the ID token     |
| Connect GitHub (OAuth2)    | ✅  | —      | Tokens stored encrypted by `credentials`, refreshed when needed |
| Connect Discord (OAuth2)   | ✅  | —      | Proves which servers the user manages; the AREA bot acts there  |

OIDC answers *who the user is*. OAuth2 answers *what AREA may do on GitHub for them*. They are stored separately (`identity` vs `credentials`). Accounts, sessions and Google login use Better Auth ([ADR-0021](adr/0021-authentication-with-better-auth.md)).

## Hooks

- `scheduler` publishes a **poll tick** for every enabled trigger at its interval.
- The GitHub connector calls the GitHub API from the trigger's last cursor (conditional requests with ETag where available).
- Each event is inserted with a unique `(trigger_id, event_key)`. An existing key is ignored, so the **same event never starts two runs**, even after a restart.
- No client needs to be open.

Webhooks are out of scope for the MVP: the product runs locally under Compose without a public URL.

Scheduling, event identification, cursors and deduplication: [ADR-0025](adr/0025-hooks-polling-and-event-identification.md).

## Workflows

### Structure (checked when saving)

- A trigger, then a linear chain of reactions.
- At most one condition, never nested, with exactly two branches.
- Branches end the workflow and never merge.
- **An empty branch is valid** and ends the run successfully.
- No limit on the number of reactions.
- Every `{{ node.key }}` must reference a key **declared** by an earlier node. Otherwise saving is refused.

### Conditions

A condition is one or more rules combined with a single `AND` or `OR`. A rule is `key` + operator + value.

| Operators                                                                       |
| ------------------------------------------------------------------------------- |
| `eq`, `neq`, `contains`, `starts_with`, `gt`, `gte`, `lt`, `lte`, `is_null`, `not_null`, `empty`, `not_empty` |

Values are a string, a number or a boolean. The graph, ids and storage rules are in [ADR-0022](adr/0022-workflow-model.md).

There is no expression language. **User input is never evaluated as code.** `{{ }}` substitution only replaces data (`str()` is the only function).

### Storage and API

Decided in [ADR-0022](adr/0022-workflow-model.md).

- A workflow has a stored `status`, `draft` or `valid`, and a separate `enabled` flag. Only a `valid` workflow can be enabled.
- A draft save checks the schema only. The structural and reference rules run on every save, set `status`, and run again on enable. An enabled workflow refuses an invalid save with `422`.
- `PUT` carries the `version` it read. A stale `version` answers `409`.
- Deletion is soft. Another user's workflow answers `404`.

### Runtime semantics

| Situation                                          | Behaviour                                                                                         |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Reaction fails with a transient error (5xx, timeout, rate limit) | The engine retries it up to **3 times** with exponential backoff (broker retry queues) |
| Still failing after the last retry                 | Node **`failed`**, the job goes to the **dead-letter queue**, following nodes are **`canceled`**, run ends as **`failed`** |
| Declared key missing at runtime                    | Node fails immediately with a `missing_key` error, **no retry** (the result would be the same)    |
| A rule compares incompatible types                 | The condition node fails with `type_mismatch`, **no retry**; run ends as **`failed`**            |
| Node never answers                                 | Timeout (config), handled as a transient error                                                    |
| Connector restarts during a job                    | Job is redelivered: messages are acknowledged only after processing                               |
| Engine restarts during a run                       | State is in the database; redelivered results are idempotent on `(run_id, attempt, node_id)`      |
| Branch is empty                                    | Run ends as **`succeeded`**                                                                       |
| Result of an older attempt arrives                 | Ignored and logged                                                                                |

Reactions must be idempotent on redelivery: each job carries `run_id + attempt + node_id`, and connectors ignore a job they have already completed. A re-run adds an `attempt` to the same run, so its jobs execute. Statuses, node results, retention (payloads 14 days, summaries 90 days) and re-run rules: [ADR-0024](adr/0024-run-model.md).

## Clients

### Web (full flow)

Register → confirm email → log in → connect GitHub → open the Builder → create a workflow with a trigger, ≥ 2 reactions and a condition → map data with `{{ }}` → save → enable → see run history.

- The Builder is a canvas on `@xyflow/vue`. It refuses invalid shapes as you edit; the server validates again at save.
- Action and REAction forms are generated from `about.json`. Nothing is hard-coded.

### Android (minimal)

- Configure the server address.
- Log in (local or Google).
- List workflows, enable or disable them.
- See recent runs and their status.

No building on mobile.

### Languages

French and English on the whole flow, on both clients. Every visible string goes through the i18n layer.

## API contract

- `core` serves the **OpenAPI** description and a browsable UI, generated from the code.
- It covers every MVP endpoint, error responses included.
- **CI regenerates the description and fails on any difference**, starting at the MVP.
- `about.json` exposes Services, Actions and REActions with identifiers, descriptions and parameters, built from connector manifests ([reference](reference/about-json.md), [ADR-0020](adr/0020-service-catalogue-and-about-json.md)).

## Additional features

### Selection

Five catalogue features, **D = 9** for 4 members (required: 2 × 4 = 8). All serve the same goal: an SME ([ADR-0009](adr/0009-target-customer.md)) must be able to rely on its workflows running alone, and we must be able to grow the catalogue without rewriting the platform.

| Feature    | Diff. | What it is                                                     | What it implies for us                                            | Why it matters to the SME customer                  |
| ---------- | :---: | -------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------- |
| ENG-ASYNC  | 3     | Workflows run outside the HTTP request, in separate workers fed by a queue | RabbitMQ ([ADR-0008](adr/0008-message-broker.md)), connector workers, timeouts and capacity in config | A slow third-party API never blocks the app; no run is lost on restart |
| ENG-EXT    | 2     | A common node interface; a connector registers itself at startup | Connector template, manifests, `about.json` built automatically, `CONTRIBUTING.md` | New tools the company uses (Teams, Slack, HR tools) can be added quickly |
| ENG-RETRY  | 2     | Bounded retries with backoff, idempotent side effects, dead-letter store | Retry policy in config, `run_id + attempt + node_id` dedup, DLQ inspect and replay | A Discord or GitHub outage does not lose or duplicate a notification |
| SYS-HEALTH | 1     | One health endpoint reporting each dependency                  | Checks for PostgreSQL, RabbitMQ, Google OIDC, scheduler, under 1 s, no secrets | Whoever runs AREA sees at once what is down          |
| ENG-ADR    | 1     | Dated decision records with alternatives and consequences      | One ADR per structuring choice, including the workflow engine; superseding links | The product can be handed to another team, which knows why it is built this way |

### Shown at the MVP

| Feature    | Where it is observable at the MVP                                                                 | Left for the Final                      |
| ---------- | ------------------------------------------------------------------------------------------------- | --------------------------------------- |
| ENG-EXT    | Connectors register at startup; adding one appears in `about.json` without touching `core`       | Live run of `CONTRIBUTING.md`        |
| ENG-ASYNC  | Runs execute in connector workers via RabbitMQ; stopping a connector loses no job                 | Timeouts and capacity set by config     |
| ENG-RETRY  | Bounded retries with backoff, dead-letter queue                                                   | DLQ inspection and replay, policy in config |
| SYS-HEALTH | Health endpoint per dependency: PostgreSQL, RabbitMQ, Google OIDC, scheduler                      | Response time and no-secret checks      |
| ENG-ADR    | Dated ADRs with status, context, alternatives, decision and consequences in [`adr/`](adr/), including the workflow engine ADR | Superseding links kept up to date as decisions change; every member can defend a rejected option |

## Build and run

```bash
cp .env.example .env   # fill in OAuth, OIDC and SMTP values
docker compose up --build
```

| Container           | Purpose                                         |
| ------------------- | ----------------------------------------------- |
| `core`              | API, OpenAPI UI, `about.json`                   |
| `connector-github`  | GitHub Actions and REActions                    |
| `connector-discord` | Discord Actions and REActions                   |
| `web`               | Vue 3 static build                              |
| `postgres`          | One database and role per module and connector  |
| `*-migrate`         | One-shot: applies Drizzle migrations, then exits |
| `rabbitmq`          | Broker and management UI                        |
| `apk-builder`       | Builds the installable Android APK              |

**No Kubernetes at the MVP.** The K8s parts of the ADRs (migrate Jobs, Helm hooks, rolling deploys, replica scaling) apply from the Final, with SYS-K8S. At the MVP, each service runs as a single Compose container.

Exact ports and URLs are listed in the README once the stack exists. Secrets come only from the environment; `.env.example` lists every variable with no real value.

## CI

Every contribution runs, with failures visible on the pull request:

- **lint, tests and build** for `core`, connectors, web and Android;
- the **OpenAPI drift check**: the description regenerated from the code must match the committed one;
- the **migration drift check**: a schema change without a generated migration fails;
- **persistence tests** against a real PostgreSQL (Testcontainers) with the committed migrations applied.

## Acceptance checklist

- [ ] `docker compose up` on a fresh clone runs every migrate service, then starts the whole stack and builds the APK.
- [ ] Killing a connector between a database commit and the publish still delivers the event exactly once (outbox).
- [ ] CI fails on a schema change without a migration.
- [ ] A new user registers, receives the confirmation email, confirms, and logs in. The same works with Google, on web and mobile.
- [ ] The user connects GitHub; no token appears in logs, messages or the dead-letter queue.
- [ ] The team's demo workflow ([issue triage](adr/0006-mvp-service-split.md#demo-workflow-issue-triage): GitHub trigger, one condition, 5 reactions) is built in the Builder and saved.
- [ ] Saving a workflow that references an undeclared key, merges branches or nests a condition is refused.
- [ ] The workflow fires with every client closed, and a given GitHub event triggers exactly one run.
- [ ] Making Discord fail produces 3 retries, a `failed` run and a dead-letter entry.
- [ ] Restarting a connector during a run loses no job and duplicates no side effect.
- [ ] Mobile lists the workflow, disables it (it stops firing), and shows its runs.
- [ ] The whole flow works in French and in English.
- [ ] CI fails when the OpenAPI description and the code disagree.
- [ ] The health endpoint reports each dependency and fails when PostgreSQL or RabbitMQ is stopped.

## Out of scope for the MVP

- Kubernetes: manifests, Helm, migrate Jobs, rolling deploys, multiple replicas (SYS-K8S).
- Splitting `core` into separate services.
- PgBouncer: one container per service stays well under `max_connections`.
- GitHub webhooks.
- More than two connectors.
- Observability dashboards (SYS-OBS).

## Still open

| Topic            | Owner / next step |
| ---------------- | ----------------- |
| Demo workflow    | Decided: issue triage ([ADR-0006](adr/0006-mvp-service-split.md#demo-workflow-issue-triage)) |
