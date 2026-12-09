---
status: proposed
date: 2026-12-09
decision-makers: AREA team (4 members)
supersedes: ADR-0012 (routing on Compose, socket proxy)
superseded-by: —
---

# ADR-0016: Compose routing without the Docker socket

> **Decision:** on Compose, Traefik routes with its **file provider** (routes in `infra/traefik/dynamic/`), and all config is **baked into images**: no Docker socket, no socket proxy, no host folder mount.
> **Why:** our hosting provider gives a Compose stack no Docker socket and no host folders (named volumes only), so the Docker provider and bind mounts of [ADR-0012](0012-reverse-proxy.md) cannot run there.

## Context

[ADR-0012](0012-reverse-proxy.md) routes on Compose with Traefik's **Docker provider**: each service carries `traefik.*` labels, and Traefik reads them through a read-only socket proxy. It also bind-mounts `infra/traefik/` and `infra/postgres/` into containers.

The hosting provider for the defense deployment, **Mikoshi**, restricts Compose stacks:

- no `privileged`, no host network, **no host folder: named volumes only**, so no Docker socket either;
- the stack variables are injected into every service and replace `${VAR}` in the file;
- services reach each other by service name;
- publishing a port (here `80`) gives an HTTPS address with a certificate: **TLS is terminated by the provider**.

The Kubernetes routing of ADR-0012 (Gateway API) is not affected.

## Decision drivers

- **Runs on the provider** (must-have): no socket, no bind mount.
- **Same stack locally and on the provider** (must-have): one `compose.yaml`.
- **Security** (important): no Docker API access for the proxy.
- **Adding a connector stays cheap** (nice to have).

## Options compared

### Weighted decision matrix

Scores go from 1 (poor) to 5 (best). Weights come from the decision drivers: **3** = must-have, **2** = important, **1** = nice to have. **Total = Σ (weight × score)**. The last row recomputes with every weight at 1, to check the result does not depend on the weights we chose.

| Criterion                 | Weight | 1 means                          | 3 means                           | 5 means                                   |
| :------------------------ | :----: | :------------------------------- | :-------------------------------- | :---------------------------------------- |
| 1. Runs on the provider   |   3    | Needs the socket or a host path  | Works with a provider-specific override | Works unchanged                      |
| 2. One stack everywhere   |   3    | Two diverging files              | One file plus an override         | One file                                  |
| 3. Security               |   2    | Proxy reads the Docker API       | Read-only API through a proxy     | No Docker API access                      |
| 4. Cost of a new route    |   1    | Edit proxy and services          | Edit one central file             | Only the service changes                  |

| Criterion                | Weight | **File provider, baked config** | Docker provider + socket proxy | Replace Traefik with another proxy |
| :----------------------- | :----: | :-----------------------------: | :----------------------------: | :--------------------------------: |
| 1. Runs on the provider  |   3    |                5                |               1                |                 5                  |
| 2. One stack everywhere  |   3    |                5                |               3                |                 5                  |
| 3. Security              |   2    |                5                |               3                |                 5                  |
| 4. Cost of a new route   |   1    |                3                |               5                |                 3                  |
| **Weighted total** (max 45) |     |             **43**              |               23               |                 40                 |
| Equal weights (max 25)   |        |             **18**              |               12               |                 18                 |

Score notes:

- Docker provider: 1 on the provider because the socket is refused; 3 on one stack because a provider override would be needed.
- Another proxy: same scores as the file provider, minus the loss of the Compose/Kubernetes routing model of ADR-0012 (not scored, see limit).

**Limit of this result**: with equal weights the file provider ties with another proxy. It wins on the model it keeps: routers, services and middlewares carry over to the Gateway API unchanged. Flip test: if the cluster moves to a proxy other than Traefik, this tie matters again.

## Decision

| Topic | Rule |
| ----- | ---- |
| Routing | Traefik **file provider**: one router and one service per public upstream in `infra/traefik/dynamic/routes.yml`, upstream reached by Compose service name (`http://web:8080`). The Docker provider and `socket-proxy` are removed. Same routers and middlewares as before. |
| Config delivery | `infra/traefik/Dockerfile` and `infra/postgres/Dockerfile` copy the Traefik config and the db-bootstrap scripts into the images. Compose builds them (`build:`); there is no bind mount. |
| Variables | `db-bootstrap` reads `.env` with `required: false`: locally Compose loads it, on the provider the injected variables are used. |
| Entry points | Unchanged. The provider publishes port `80` and terminates HTTPS; `websecure` stays for the defense setup and local runs. |
| Adding a connector | Add a router and a service in `routes.yml` (or a file next to it) for the connector. Cost accepted in ADR-0012's "Revisit when". |
| Kubernetes | Unchanged: Gateway API. |

## Security

| Aspect              | Content |
| ------------------- | ------- |
| Attack surface      | Removes the socket proxy container and its internal network. Traefik no longer talks to any Docker API. |
| What we get         | A compromised Traefik cannot list containers or read their environment variables (the residual risk of ADR-0012 on Compose is gone). Routes are an explicit, reviewed file: a new container is never exposed by a label. |
| What we must do     | Keep `routes.yml` as the only place that declares public routes; review it in every PR that adds a route. Keep the `no host path or Docker socket` check in `scripts/compose-smoke.sh`. |
| Residual risks      | Config changes need an image rebuild. Traffic behind the proxy is plain HTTP on the Docker network, and TLS ends at the provider, so we trust its edge. A typo in `routes.yml` drops routes. |
| Related features    | SEC-THREAT, SYS-SECRETS |

## Consequences

- No Docker socket anywhere in the stack; ADR-0012's "Socket" confirmation item no longer applies.
- Two small Dockerfiles to maintain; config changes need `docker compose up --build`.
- A new public route edits `infra/traefik/dynamic/`, not only the service.
- Provider facts are a deployment constraint: if it changes, revisit this ADR.

## Confirmation

- [ ] `docker compose config` shows no `type: bind` volume and no `/var/run/docker.sock`.
- [ ] `scripts/compose-smoke.sh` passes (routing, headers, isolation, logs).
- [ ] On the provider: publishing port `80` serves the SPA over HTTPS.

## Revisit when

- The provider offers a read-only Docker API or host folders: the Docker provider returns as an option.
- Routes multiply (many connectors): generate `routes.yml` from each connector's manifest.

## Related

- [ADR-0012: Reverse proxy](0012-reverse-proxy.md), partially superseded (routing on Compose, socket proxy, config mounts).
- [Deployment](../deployment.md) (Mikoshi runbook).
- [ADR-0004: Persistence](0004-persistence.md) (db-bootstrap).
