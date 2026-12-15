# AREA

AREA is an automation platform in the spirit of IFTTT and Zapier, built as an Epitech third-year project.

Users connect third-party **services** (mail, storage, messaging, and so on), then build **workflows**: an **Action** (an event detected in a service, such as a new email) triggers one or more **REActions** (tasks performed in a service, such as saving an attachment or sending a message). Workflows run on the server, so they keep working when no client is open.

The product has three parts:

- an **application server** that holds the business logic, the service connectors and the workflow engine;
- a **web client**, where workflows are built;
- an **Android client**, where workflows are listed, turned on or off, and their runs are shown.

## Team

| Member | Email |
|---|---|
| Charles Mahoudeau | charles.mahoudeau@epitech.eu |
| Ethan Charpentier | ethan.charpentier@epitech.eu |
| Matthieu Coraleau | matthieu.coraleau@epitech.eu |
| Noé Caillaud | noe.caillaud@epitech.eu |

## Stack

The choices below are recorded as architecture decision records (ADRs) in [apps/docs/src/adr/](apps/docs/src/adr/):

- **Back end**: TypeScript + NestJS, one `core` service plus one service per connector
- **Web**: Vue 3 + Vite
- **Mobile**: Android with Jetpack Compose
- **Persistence**: PostgreSQL with Drizzle ORM
- **Deployment**: Docker Compose, with Kubernetes as the target

The MVP scope is described in [apps/docs/src/mvp.md](apps/docs/src/mvp.md).

## Repository

This is a pnpm workspace (Node.js 26+, pnpm 12.23.0 via `corepack enable`).

```sh
pnpm install   # also installs the Git hooks
pnpm build
pnpm web:dev   # web client (http://localhost:5173)
pnpm docs:dev  # documentation site
```

Full development setup (prerequisites, Git hooks, Claude Code plugins, commands, workflow) is in [CONTRIBUTING.md](CONTRIBUTING.md).

The code is released under the [MIT licence](LICENSE).

| Path | Content |
|---|---|
| [apps/core/](apps/core/) | Application server (NestJS on Fastify): one module per bounded context, see [Core server](#core-server) |
| [apps/web/](apps/web/) | Web client (Vue 3 + Vite, Tailwind CSS, vue-i18n in French and English) |
| [apps/docs/](apps/docs/) | Documentation site (VitePress): ADRs, MVP scope |
| [apps/connector-template/](apps/connector-template/) | Source of every connector, copied by `pnpm new-connector <name>`; never deployed. See [CONTRIBUTING.md](CONTRIBUTING.md#connectors) |
| [packages/](packages/) | Shared libraries (`@area/*`): `contracts` holds the types and Zod schemas shared by core, connectors and web; [`config`](packages/config/) validates each service's configuration; [`db`](packages/db/) connects a service to its PostgreSQL databases and runs their migrations; [`messaging`](packages/messaging/) sends and consumes RabbitMQ messages (acks, retries, dead letters); [`connector-kit`](packages/connector-kit/) boots and migrates a connector; [`auth-kit`](packages/auth-kit/) gives every route the current user behind a global guard; shared TypeScript, ESLint and Vitest config; `placeholder` only proves the pipeline |

## Web client

```sh
cp apps/web/.env.example apps/web/.env   # optional: API base URL, not used yet
pnpm web:dev                             # dev server with hot reload on http://localhost:5173
pnpm web:build                           # static bundle in apps/web/dist/
pnpm web:preview                         # serve the built bundle locally to check it
```

The language follows the browser on the first visit (French if the browser is in French, English otherwise), and the switcher's choice is remembered in `localStorage`. Light and dark themes follow the system setting. Component tests use Vitest, jsdom and Testing Library, and `eslint-plugin-vuejs-accessibility` runs as part of `pnpm lint`.

## Android client

[apps/mobile/](apps/mobile/) is outside the pnpm workspace; the `android` CI job builds it. To get the APK of a pull request or of `main`, open its CI run on GitHub, download the `app-debug` artifact (kept 14 days), unzip it and install with `adb install app-debug.apk`.

## Core server

[apps/core/](apps/core/) is one NestJS service made of seven modules (ADR-0006), each extractable into its own service later. All HTTP routes are served under the `/api` prefix, which Traefik forwards untouched.

| Module | Owns |
|---|---|
| `gateway` | HTTP entry of the API (today `GET /api/ping`, liveness, and `GET /api/health`, `503 degraded` while the broker is unreachable; both typed by `HealthResponse` from `@area/contracts`) |
| `identity` | Users, local and OIDC authentication |
| `credentials` | Delegated credentials (OAuth 2.0 tokens) |
| `workflow` | Workflow model and save-time validation |
| `catalog` | Services, Actions, REActions and `about.json` |
| `scheduler` | Hooks and polling |
| `engine` | Workflow runs |

`catalog`, `engine` and `credentials` each consume their own RabbitMQ queue (`core.catalog`, `core.engine`, `core.credentials`) with [`@area/messaging`](packages/messaging/README.md) (ADR-0008). `catalog` stores the last manifest of each connector in its own database, accepted only from that connector's broker user, and exposes it to other modules through `CatalogReader` ([ADR-0020](apps/docs/src/adr/0020-service-catalogue-and-about-json.md)). For now `engine` only logs the events and job results it receives (through its inbox), and `credentials` answers every token request with `not_connected`.

The API description is served by core itself: <http://localhost:3000/api/openapi.json> (OpenAPI) and <http://localhost:3000/api/docs> ([Scalar](apps/docs/src/adr/0018-api-reference-ui.md) API reference, served by core, no CDN), generated from the Zod schemas of `@area/contracts` ([ADR-0017](apps/docs/src/adr/0017-openapi-generation-from-zod-contracts.md)). A test in `apps/core` fails when a real response disagrees with the spec.

Only `gateway` has code so far. `identity`, `credentials`, `workflow` and `engine` each own a PostgreSQL database (ADR-0004) with its own runtime role, registered with `DbModule` in the module itself; core refuses to start when one of their `<NAME>_DATABASE_URL` is missing. Each module keeps its schema, `drizzle.config.ts` and migrations under `src/modules/<name>/`, and starts from an empty baseline migration. Compose applies them with the one-shot `core-migrate` service (owner role) before core starts; see [packages/db](packages/db/README.md) to add a table. Run it with `pnpm --filter @area/core build && pnpm --filter @area/core start` (`PORT`, default 3000), or `pnpm --filter @area/core test`.

## Service configuration

Each back-end service (`core`, every connector) reads its settings from environment variables and validates them at startup with [`@area/config`](packages/config/). A service declares only its own keys, as a [Zod](https://zod.dev) schema next to its `AppModule`:

```ts
// apps/core/src/env.ts
import { z } from 'zod';

export const coreEnv = z.object({
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.url(),
  SWAGGER_ENABLED: z.stringbool().default(false), // not z.coerce.boolean(): it reads "false" as true
});
```

```ts
// apps/core/src/app.module.ts
@Module({ imports: [createConfigModule(coreEnv)] })
export class AppModule {}

// in a provider: values are typed, an unknown key fails `pnpm typecheck`
constructor(private readonly config: TypedConfigService<typeof coreEnv>) {}
this.config.get('PORT', { infer: true }); // number
```

If a variable is missing or invalid, the service exits with a non-zero code and lists every bad key, never its value:

```text
EnvValidationError: Invalid environment, the service cannot start:
  - PORT: invalid (Invalid input: expected number, received NaN)
  - DATABASE_URL: missing
```

An empty value (`KEY=`) counts as unset: the default applies, or the key is reported as missing. Only declared keys are returned, so a service never reads another service's variables through its config. Every key goes in [.env.example](.env.example) under its service's heading, with no real value.

## Run with Docker Compose

Requires Docker with Compose v2. From a fresh clone:

```sh
cp .env.example .env
docker compose up --build -d   # build the images and start the stack
docker compose ps              # every service should be "healthy"
docker compose down            # stop and remove the containers
pnpm compose:smoke             # build, start, check routing/headers/isolation of compose.mikoshi.yaml, stop (--keep to leave it up)
```

One file per target, all built on [compose.base.yaml](compose.base.yaml) (the services, shared): [compose.yaml](compose.yaml) is local (Traefik reads Docker labels through a socket proxy), [compose.mikoshi.yaml](compose.mikoshi.yaml) is Mikoshi (Traefik file provider, no socket), [compose.coolify.yaml](compose.coolify.yaml) is Coolify (its own proxy, no Traefik here). Change a service in `compose.base.yaml` once; add only routing to a target file.

The web client, `core` and PostgreSQL run in Compose for now; the connectors and RabbitMQ will be added with their services (#24).

| URL | What |
|---|---|
| <http://localhost> | Web client, through Traefik |
| <https://localhost> | Same, with Traefik's self-signed default certificate |
| <http://localhost/api/ping> | Core API (everything under `/api`), through Traefik |
| <http://localhost/api/about.json> | Services, Actions and REActions the clients offer ([reference](apps/docs/src/reference/about-json.md)) |
| <http://127.0.0.1:8080/dashboard/> | Traefik dashboard (loopback only) |
| `http://127.0.0.1:8080/ping`, `/metrics` | Traefik health and Prometheus metrics (loopback only) |
| <http://127.0.0.1:8025> | Mailpit, the mail core sent (with `compose.dev.yaml` only, loopback only) |

Ports and HSTS are set in `.env` (see [.env.example](.env.example)). Change `HTTP_PORT` / `HTTPS_PORT` if 80 or 443 are already in use.

How it fits together ([ADR-0012](apps/docs/src/adr/0012-reverse-proxy.md)):

- **Traefik** ([infra/traefik/](infra/traefik/)) is the only container with published ports. Public routes are declared in [infra/traefik/dynamic/routes.yml](infra/traefik/dynamic/routes.yml) (file provider, [ADR-0016](apps/docs/src/adr/0016-compose-routing-without-the-docker-socket.md)). Shared middlewares (`security-headers`, `edge-rate-limit`) are in [infra/traefik/dynamic/middlewares.yml](infra/traefik/dynamic/middlewares.yml).
- On Mikoshi (`compose.mikoshi.yaml`): no Docker socket and no host folder mount, because the hosting provider allows neither: Traefik's config and the db-bootstrap and broker-bootstrap scripts are baked into images ([infra/traefik/Dockerfile](infra/traefik/Dockerfile), [infra/postgres/Dockerfile](infra/postgres/Dockerfile), [infra/rabbitmq/Dockerfile](infra/rabbitmq/Dockerfile)). After editing them, run `docker compose -f compose.mikoshi.yaml up --build`. Local `compose.yaml` bind-mounts `infra/traefik/traefik.local.yml` and `dynamic/middlewares.yml` instead, so a change there needs only a restart; keep `traefik.local.yml` in step with `traefik.yml`. Deployment on Mikoshi: see [the deployment doc](apps/docs/src/deployment.md).
- **PostgreSQL** ([ADR-0004](apps/docs/src/adr/0004-persistence.md)) is never published and sits on the internal `data` network. The one-shot **db-bootstrap** service ([infra/postgres/bootstrap.sh](infra/postgres/bootstrap.sh)) creates one database and two roles per service (`<db>_owner` for migrations, `<db>_runtime` for the app) on every `up`, then exits 0. To reach PostgreSQL from the host (psql, Drizzle Studio), add [compose.dev.yaml](compose.dev.yaml): `docker compose -f compose.yaml -f compose.dev.yaml up -d` binds it to `127.0.0.1:${POSTGRES_PORT}`. Services use it through [`@area/db`](packages/db/), see [its README](packages/db/README.md#add-a-table-and-a-migration).
- **RabbitMQ** ([ADR-0008](apps/docs/src/adr/0008-message-broker.md)) carries every exchange between core and connectors. It is never published, sits on the `data` network and has no `guest` user. The one-shot **broker-bootstrap** service ([infra/rabbitmq/bootstrap.sh](infra/rabbitmq/bootstrap.sh)) creates the `area` vhost, one broker user per service with read access to its own queues only, and each work queue with its retry queues and bounded dead-letter queue, on every `up`, then exits 0. Connectors provision their own user and queue from their `compose.yaml`. With [compose.dev.yaml](compose.dev.yaml), AMQP and the management UI are bound to `127.0.0.1:${RABBITMQ_PORT}` and `127.0.0.1:${RABBITMQ_MANAGEMENT_PORT}`.
- **Mail** (the account confirmation mail, #119) goes out over SMTP with the `SMTP_*` and `MAIL_FROM` keys of `.env`; core refuses to start without `SMTP_HOST` and `MAIL_FROM`. The [.env.example](.env.example) values point at **Mailpit**, a fake SMTP server in [compose.dev.yaml](compose.dev.yaml): `docker compose -f compose.yaml -f compose.dev.yaml up -d`, then read the mail at `http://127.0.0.1:${MAILPIT_PORT}`. Without the dev file, sends fail and core logs `Confirmation mail not sent: EDNS`. On a real host, set your provider's SMTP settings instead (e.g. Brevo: `smtp-relay.brevo.com`, port 587, `SMTP_SECURE=false`, plus its login). With a login, core requires TLS (`SMTP_SECURE=true`, or STARTTLS on 587) and refuses to send otherwise, so the password never travels in clear. Logs show the outcome of each send, never the address, the link or the credentials.
- **Google sign-in** (#126, [ADR-0021](apps/docs/src/adr/0021-authentication-with-better-auth.md)) is optional: without `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, the "Continue with Google" button brings the user back to the login page with a "not available" message. To turn it on, in the [Google Cloud console](https://console.cloud.google.com/): set up the OAuth consent screen (in *Testing*, add the team as test users), then create an OAuth client of type **Web application** with the authorized redirect URI `<PUBLIC_URL>/api/auth/callback/google`, once per host (`http://localhost/api/auth/callback/google` locally, the defense host's URL there). Put both values in `.env` and recreate `core`. The Android app (#130) uses the same client ID. The web flow is `GET /api/auth/google/start?redirect=<path>` (a path of the web client only), then Google, then the callback, which sets the session cookie and opens `<path>`. A failure lands on `/login?error=<code>`: `access_denied` (cancelled at Google), `account_not_linked` (an unconfirmed local account has that email), `google_unavailable` (not configured), anything else (expired, replayed or foreign `state`) shows a generic message.
- The **web** image ([apps/web/Dockerfile](apps/web/Dockerfile), built from the repository root) builds the Vite bundle, then serves it with unprivileged nginx on port 8080. Unknown paths return `index.html` (SPA fallback), hashed `/assets/` are cached for a year, and the CSP is set there ([apps/web/docker/](apps/web/docker/)).
- The **core** image ([apps/core/Dockerfile](apps/core/Dockerfile), built from the repository root) builds `@area/contracts`, `@area/config` and `@area/db` before core, then ships only the production dependencies, as the unprivileged `node` user on a read-only filesystem. Traefik routes `/api` to it without rewriting the path.
