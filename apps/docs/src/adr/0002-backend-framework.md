---
status: proposed
date: 2026-11-25
decision-makers: AREA team (4 members)
supersedes: —
superseded-by: —
---

# ADR-0002: Back-end framework

> **Decision:** every back-end service is written in **TypeScript on Node.js with NestJS**.
> **Why:** it is the only candidate that imposes a module structure on ~15 services, shares a language with the Vue 3 web client, and ships OpenAPI and broker transports out of the box. It is also the team's first choice after the spikes.

## Context

[ADR-0001](0001-service-granularity.md) splits the server into ~12–15 services (`gateway`, `identity`, `credentials`, `workflow`, `engine`, one `connector-<name>` per third-party service, …). We now need to decide **which language and framework those services are written in**.

- The web client is **Vue 3** (TypeScript). The Android client is **Jetpack Compose** (Kotlin).
- The code lives in a **monorepo** with a shared connector SDK and shared message contracts (ADR-0001).
- The server must serve an **OpenAPI** description, and a test must fail when code and description disagree.
- The broker is not chosen yet (Redis, RabbitMQ, NATS, Kafka are candidates). The framework must not force that choice.
- Targeted features that depend on the framework: ENG-EXT, ENG-ASYNC, ENG-RETRY, SYS-HEALTH, SYS-OBS, SEC-AUTH.

## Decision drivers

1. **Uniform structure**: ~15 services written by 4 people must look the same, so anyone can work on any service.
2. **Shared contracts**: message schemas, `about.json` types and the connector SDK are written once and used by every service and by the web client.
3. **OpenAPI as a contract**: the description is generated from the code and checked by a test, not maintained by hand.
4. **Broker independence**: switching broker must not mean rewriting the services.
5. **Ecosystem**: OAuth2 / OIDC, validation, health checks, metrics and job queues are available as maintained libraries.
6. **Footprint**: ~15 instances must run on the demo cluster and with Docker Compose.

## Evidence: spikes

Each member built the same thing with one framework: a `GET /ping` route answering `{"status": "ok"}` on port 8080, with configuration read from the environment. Notes are in Notion (AREA › Architecture › Ranking).

| Spike  | Framework     | Time   | Pros reported                                                                  | Cons reported                                                                                     |
| ------ | ------------- | ------ | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Matt   | NestJS (TS)   | —      | Guided project generation, good AI tooling, clear docs, module separation      | Config via env only (risk of a huge `.env`), unit tests felt poorly integrated                    |
| Charles | Hono (TS)    | 5 min 20 | Very fast, very simple, Node ecosystem, deploys anywhere, hot reload         | Code differs per runtime, no imposed file structure ("can quickly become a mess"), maybe too simple |
| Ethan  | Fiber (Go)    | 5 min 19 | Very fast, easy, readable code, single binary to deploy                      | No imposed structure, install and JSON response hard to find in the docs, no hot reload, needs `godotenv` for `.env` |
| Noé    | Actix (Rust)  | —      | Accessible docs, standard install with Cargo                                   | Verbose, functional style not always easy to grasp                                                |

**Team ranking after the spikes:** 1. NestJS, 2. Hono, 3. Go (Fiber), 4. Rust (Actix).

What the spikes show: all four reach a running endpoint quickly, so **time to "hello world" does not separate them**. The difference is structure. Hono and Fiber impose none, and two spike authors flagged it as a risk. NestJS is the only one that imposes it.

## Options compared

|                        | **NestJS (TS)** | Hono (TS)      | Fiber (Go)     | Actix (Rust)   |
| :--------------------- | :-------------- | :------------- | :------------- | :------------- |
| 1. Uniform structure   | 🟢 **Yes**      | 🔴 No          | 🔴 No          | 🔴 No          |
| 2. Shared contracts    | 🟢 **Yes**      | 🟢 Yes         | 🔴 No          | 🔴 No          |
| 3. OpenAPI from code   | 🟢 **Yes**      | 🟡 Add-on      | 🟡 Add-on      | 🟡 Add-on      |
| 4. Broker independence | 🟢 **Yes**      | 🔴 No          | 🔴 No          | 🔴 No          |
| 5. Ecosystem           | 🟢 **Yes**      | 🟡 Partial     | 🟡 Partial     | 🟡 Partial     |
| 6. Footprint           | 🟡 **Medium**   | 🟢 Low         | 🟢 Very low    | 🟢 Very low    |
| Learning curve (spikes) | 🟡 Medium      | 🟢 Low         | 🟢 Low         | 🔴 High        |
| Security building blocks (validation, guards, rate limiting) | 🟢 **First-party** | 🟡 Middleware to assemble | 🟡 Middleware to assemble | 🟡 Middleware to assemble |
| Supply-chain exposure   | 🔴 **Large npm tree** | 🟡 Smaller npm tree | 🟢 Go modules, small | 🟢 Cargo, small |

- **NestJS**: modules and dependency injection give every service the same shape. `@nestjs/microservices` offers one API over Redis, RabbitMQ, NATS and Kafka. `@nestjs/swagger` generates OpenAPI from controllers and DTOs. `@nestjs/terminus` covers health checks. The cost is more concepts to learn and more memory per service.
- **Hono**: the strongest alternative. Same language, lightweight, fast. But every service would invent its own structure, and broker, OpenAPI and DI wiring would be glue code we write and maintain ourselves.
- **Fiber**: smallest runtime and simplest deployment. But it shares no code with any client, imposes no structure, and the spike found the docs harder to navigate.
- **Actix**: best raw performance, but verbose and the hardest to learn for the team. Performance is not a driver: the bottleneck is third-party APIs, not our CPU.

## Weighted decision matrix

Scores go from 1 (poor) to 5 (best) and follow the table above. Weights come from the decision drivers: **3** = must-have, **2** = important, **1** = nice to have. **Total = Σ (weight × score)**. The last row recomputes with every weight at 1, to check the result does not depend on the weights we chose.

| Criterion                       | Weight | **NestJS** | Hono | Fiber | Actix |
| :------------------------------ | :----: | :--------: | :--: | :---: | :---: |
| 1. Uniform structure            | 3      | **5**      | 2    | 2     | 2     |
| 2. Shared contracts (TypeScript with the web client) | 3 | **5** | 5 | 1 | 1 |
| 3. OpenAPI from code            | 2      | **5**      | 3    | 2     | 3     |
| 4. Broker independence          | 2      | **5**      | 2    | 2     | 2     |
| 5. Ecosystem                    | 2      | **5**      | 3    | 3     | 3     |
| 6. Footprint                    | 1      | **2**      | 4    | 5     | 5     |
| Learning curve (spikes)         | 2      | **3**      | 5    | 4     | 1     |
| Security building blocks        | 2      | **5**      | 3    | 3     | 3     |
| Supply-chain exposure           | 1      | **2**      | 3    | 5     | 4     |
| **Weighted total** (max 90)     |        | **80**     | 60   | 47    | 42    |
| Equal weights (max 45)          |        | **37**     | 30   | 27    | 24    |

Score notes:

- **OpenAPI**: Hono gets 3 with `@hono/zod-openapi` (schemas written as Zod, routes rewritten through it). Fiber gets 2: `swaggo/swag` builds the description from **code comments**, which drift from the code. Actix gets 3 with `utoipa` macros on each handler.
- **Broker independence**: none of Hono, Fiber or Actix has a transport abstraction; each broker client (`amqplib`, `amqp091-go`, `lapin`) is called directly, so changing broker means rewriting every consumer.
- **Footprint**: a NestJS service idles around 60–100 MB of RAM, a Go or Rust binary around 10–20 MB. Weight 1, because ~15 services still fit on the demo cluster.
- **Supply chain**: a fresh NestJS project pulls several hundred npm packages; Go and Cargo trees are an order of magnitude smaller.

NestJS loses on footprint, learning curve and supply chain, but those are the low-weight criteria. It leads by 20 points over Hono, and still leads with equal weights.

## Decision

### Stack per service

| Layer        | Choice                                 | Why                                                    |
| ------------ | -------------------------------------- | ------------------------------------------------------ |
| Runtime      | Node.js LTS                            | Same runtime as the web client tooling                 |
| Language     | TypeScript (`strict`)                  | Shared types with Vue 3                                |
| Framework    | NestJS                                 | Modules, DI, transports, OpenAPI                       |
| HTTP adapter | Fastify                                | Lower overhead than the default Express adapter        |
| Validation   | DTOs validated at the edge             | Bad input is refused before it reaches business logic  |
| Config       | `@nestjs/config` with a validated schema per service | Answers the spike's "huge `.env`" concern: each service declares and validates only its own keys, and fails at startup if one is missing |
| OpenAPI      | `@nestjs/swagger`, served by `gateway` | Description generated from the code (driver 3)         |
| Messaging    | `@nestjs/microservices`                | Broker chosen in a later ADR, swappable by config      |
| Health       | `@nestjs/terminus`                     | One endpoint per dependency (SYS-HEALTH)               |

### Rules

| Topic           | Rule                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Shared packages | `contracts` (message schemas, `about.json` types) and `connector-sdk` are monorepo packages. Services import them, never copy them. |
| Connectors      | A connector is a NestJS app that implements the SDK interface and registers its manifest at startup (ENG-EXT).                       |
| Business logic  | Lives in providers, not in controllers or message handlers. Handlers only translate transport → use case.                            |
| OpenAPI         | The generated description is committed. CI regenerates it and fails on any diff, and contract tests run against it.                  |
| Boundaries      | One NestJS app per service. A module from one service is never imported by another service.                                          |
| Tests           | Unit tests sit next to the provider they test and run in CI. This answers the spike's concern about test integration.               |

### Hybrid deployment

NestJS modules make the split between services a deployment choice, not a rewrite. The same modules can run as separate apps (ADR-0001 target) or be mounted together in one process if the footprint check below fails. This matches the "hybrid architecture" idea in the team's notes. It is the fallback, not the plan.

## Security

NestJS does not make the services secure by itself. It gives one place to put each protection (pipes, guards, interceptors), so every service applies the same ones. The main cost is the size of the npm dependency tree.

| Aspect          | Content |
| --------------- | ------- |
| Attack surface  | Every HTTP route of `gateway`, every broker handler, and every npm package in the tree. |
| What we get     | **Input validation at the edge**: a global validation pipe with a whitelist; unknown fields are rejected, not silently kept. **Deny by default**: a global auth guard protects every route; public routes (`/health`, login, `about.json`) are marked explicitly with `@Public()`, so a forgotten decorator fails closed. **Rate limiting** with `@nestjs/throttler`, answering `429` with a `Retry-After` header (SEC-AUTH). **Type safety** (`strict`): fewer type-confusion bugs on payloads. Maintained OIDC / OAuth 2.0 libraries (e.g. `openid-client`) instead of hand-written flows. |
| What we must do | Security headers on `gateway` (`@fastify/helmet`) and a **CORS allow list** limited to the web client origin. Validate **broker messages** against `contracts` in the same way as HTTP bodies: a message is untrusted input. Error responses never include stack traces or internal details. Logs never contain passwords, tokens or `Authorization` headers (a redaction list in the logger). **Supply chain**: committed `pnpm-lock.yaml`, install scripts only for allow-listed packages (`allowBuilds` in `pnpm-workspace.yaml`), pnpm's minimum release age before a new version is installed, and a dependency scan in CI. |
| Residual risks  | A malicious or compromised npm package runs with the service's rights; the lockfile and release-age gate reduce but do not remove this. The `{{ }}` substitution must never evaluate code: that rule belongs to the workflow engine ADR, not to the framework. Rate limiting per replica is approximate without a shared store. |
| Related features | SEC-AUTH, SEC-DEPS, SYS-SECRETS. |

## Consequences

**Good**

- Message contracts and `about.json` types are written once and type-checked in every service and in the web client.
- All services share the same layout, so moving between services costs little.
- The broker decision stays open: services change transport by configuration.
- OpenAPI cannot drift silently from the code.

**Bad**

- Node.js uses more memory per service than Go or Rust. With ~15 services, the total must be measured early.
- Decorators and DI add framework "magic" that members must learn. The spike rated it as the medium learning curve.
- CPU-heavy work (e.g. AI-MULTIMODAL processing) blocks the event loop and must run in a worker thread or a separate service.
- No language shared with the Android client: its API client is generated from the OpenAPI description instead.

## Confirmation

The decision holds only if all of these pass in a PoC. Otherwise, revisit (Hono is the first alternative, then Go).

- [ ] **Shared contract**: change a field in `contracts`; the build fails in every service and in the web client that use it.
- [ ] **OpenAPI drift**: change a DTO without regenerating; CI fails.
- [ ] **Broker swap**: the same connector runs on two transports (e.g. Redis and NATS) by changing only configuration.
- [ ] **New connector**: a connector built from `connector-sdk` appears in `about.json` without touching other services.
- [ ] **Config**: a service started with a missing required variable refuses to start with a clear message.
- [ ] **Footprint**: measure idle memory per service; the full stack fits on the demo cluster and with Docker Compose.
- [ ] **Deny by default**: a new route added without `@Public()` answers `401` to an anonymous request.
- [ ] **Validation**: a body with an unknown field or a wrong type is rejected with `400`, and the handler is never called.
- [ ] **Rate limit**: repeated login attempts get `429` with a `Retry-After` header.

## Related

- [ADR-0001: Service granularity](0001-service-granularity.md).
- Spikes and team ranking: Notion, AREA › Architecture › Ranking.
- Next ADRs: broker, database engine (PostgreSQL is the candidate), ORM, workflow engine, web front-end (Vue 3), Android (Jetpack Compose).
- Requirements: [CLAUDE.md](https://github.com/Matt4401/area/blob/main/CLAUDE.md).
