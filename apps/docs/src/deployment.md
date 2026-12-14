# Deployment

> **In short:** the stack runs on **Mikoshi** from `compose.mikoshi.yaml`, which shares its services (`compose.base.yaml`) with the local `compose.yaml` and the Coolify `compose.coolify.yaml`. Mikoshi allows no Docker socket and no host folder, so all config is baked into images. Publish port `80`, set the variables, and Mikoshi gives an HTTPS address.

Decision record: [ADR-0016](/adr/0016-compose-routing-without-the-docker-socket).

## What Mikoshi imposes

| Mikoshi rule | Consequence in the repository |
| :-- | :-- |
| No `privileged`, no host network | Nothing in `compose.mikoshi.yaml` or `compose.base.yaml` uses them. |
| No host folders, named volumes only | No bind mount. Traefik's config and the db-bootstrap and broker-bootstrap scripts are copied into images ([infra/traefik/Dockerfile](https://github.com/Matt4401/area/blob/main/infra/traefik/Dockerfile), [infra/postgres/Dockerfile](https://github.com/Matt4401/area/blob/main/infra/postgres/Dockerfile), [infra/rabbitmq/Dockerfile](https://github.com/Matt4401/area/blob/main/infra/rabbitmq/Dockerfile)). RabbitMQ keeps its data in the `rabbitmqdata` volume. |
| No Docker socket | Traefik uses its file provider, not Docker labels. No socket proxy. |
| Stack variables go to **every** service and replace `${VAR}` in the file | `.env` is not shipped. `db-bootstrap` reads it with `required: false`, so the injected variables are used. |
| Services reach each other by name | Routes use service names, e.g. `http://web:8080` in `routes.yml`. |
| CPU and memory are shared between the stack's services | No per-service limits are set in the compose files. |
| Publishing a port gives an HTTPS address with a certificate | Publish `80` (Traefik). HTTPS ends at Mikoshi; traffic behind it is plain HTTP. |

## Deploy

1. **Variables.** Set every key of [.env.example](https://github.com/Matt4401/area/blob/main/.env.example) in the stack's variables on Mikoshi, with real values:
   - `POSTGRES_PASSWORD` and every `<DB>_DB_OWNER_PASSWORD` / `<DB>_DB_RUNTIME_PASSWORD`: long, random, never the dev values.
   - `RABBITMQ_ADMIN_PASSWORD` and every `<SERVICE>_BROKER_PASSWORD`: same. The admin password is applied on the first start of an empty `rabbitmqdata` volume only.
   - `HSTS_SECONDS=31536000` (the HTTPS address is real, so HSTS is safe).
   - `HTTP_PORT`, `HTTPS_PORT`, `TRAEFIK_DASHBOARD_PORT`: keep the defaults unless Mikoshi says otherwise. The dashboard port is bound to `127.0.0.1` and unreachable from outside.
2. **Stack.** Provide `compose.mikoshi.yaml` and the repository as the build context: the `traefik`, `web`, `db-bootstrap` and `broker-bootstrap` services are built from it (`build:`). Do not add `compose.dev.yaml`: it publishes PostgreSQL and RabbitMQ.
3. **Publish port `80`** in Mikoshi's *Adresses publiques* panel. It returns the HTTPS address.
4. **Check** with the list below.

## Check a deployment

- The HTTPS address serves the web client, and a deep link (`/workflows/42`) too.
- Responses carry `Strict-Transport-Security`, `X-Frame-Options` and `X-Content-Type-Options`.
- `db-bootstrap` exited with code 0 (logs end with `<db> ready` lines).
- `broker-bootstrap` exited with code 0 (logs end with `<user> ready` lines).
- Only Traefik is published; PostgreSQL, RabbitMQ and `web` are not reachable from outside.

The same stack is checked locally by `scripts/compose-smoke.sh`.

## Deploy on Coolify

Use `compose.coolify.yaml`: Coolify's own proxy does TLS and routing, so it has no Traefik and publishes no port (Coolify advises against `ports:`).

1. Git-based Docker Compose application, Base Directory `/`, Docker Compose Location `/compose.coolify.yaml`. Coolify merges its `include:` of `compose.base.yaml` itself (Compose 2.25+ on the server).
2. Set every key of `.env.example` in the Coolify variables, plus `PUBLIC_URL=https://<host>`.
3. Domains: `web` on `https://<host>` port 8080, `core` on `https://<host>/api` port 3000. One origin, as `BETTER_AUTH_URL` and `WEB_ORIGIN` require.

Not covered there, unlike `routes.yml` and `middlewares.yml`: the security headers on `core` responses, the edge rate limit, and the access-log rule that drops the request path (an OAuth `code` is in the query string). Whether Coolify strips `/api` before `core` is not documented: check it on the first deploy, `core` expects the prefix kept.

## Update

Config lives in the images, so any change to `infra/traefik/`, `infra/postgres/` or `infra/rabbitmq/` needs a rebuild and a redeploy of the stack. `db-bootstrap` and `broker-bootstrap` run on every start and are idempotent.

## Add a public route

Add a router and a service for it in `infra/traefik/dynamic/routes.yml`, then redeploy. A container without a route is never public.

## Known gaps

- The exact upload and rebuild steps on Mikoshi are not documented here yet: fill step 2 once the first deployment is done.
- `websecure` (`:443`) is unused behind Mikoshi: it has no certificate of its own.
- Backups of the PostgreSQL named volume (`pgdata`) are not set up.
