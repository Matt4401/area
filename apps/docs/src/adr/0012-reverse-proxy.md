---
status: proposed
date: 2026-12-03
decision-makers: AREA team (4 members)
supersedes: —
superseded-by: ADR-0016 (routing on Compose, socket proxy)
---

# ADR-0012: Reverse proxy

> **Partially superseded by [ADR-0016](0016-compose-routing-without-the-docker-socket.md):** on Compose, routes come from Traefik's file provider and there is no Docker socket or socket proxy. The Docker provider, socket proxy and "Socket" confirmation below describe the previous design.

> **Decision:** **Traefik v3** is the single public entry point. It routes by path to the web client, `core` and (later) connectors, using **Docker labels** on Compose and the **Kubernetes Gateway API** on the cluster.
> **Why:** it is the only candidate with one routing model, maintained by one project, on both Docker Compose and Kubernetes, and each service declares its own routes, so adding a connector touches only that connector.

## Context

The product exposes several things to browsers and the Android app:

| Public path             | Upstream                | Since    |
| ----------------------- | ----------------------- | -------- |
| `/`                     | web client (static SPA) | MVP      |
| `/api/*`                | `core` (gateway module) | MVP      |
| `/api/docs`             | `core` (OpenAPI UI)     | MVP      |
| `/about.json`           | `core` (catalog module) | MVP      |
| `/webhooks/<service>/*` | `connector-<service>`   | Post-MVP, when a connector switches from polling to webhooks |

Nothing else is public: RabbitMQ (AMQP and management UI), PostgreSQL and the proxy's own dashboard stay internal ([ADR-0008](0008-message-broker.md), [ADR-0001](0001-service-granularity.md)).

A reverse proxy is **not** the `gateway` of [ADR-0001](0001-service-granularity.md). `gateway` is application code: authentication, OpenAPI, request validation. The proxy is infrastructure in front of it: TLS termination, routing to the right container, security headers, access logs. Without one, `core` would serve the SPA, terminate TLS in Node and be the only door, and connectors could never receive webhooks without going through `core`.

Serving the web client and the API from **one origin** also matters:

- no CORS between the web client and the API (the CORS allow list of [ADR-0002](0002-backend-framework.md) shrinks to nothing for the web client);
- session cookies can be `SameSite=Strict` and `Secure` (amended by [ADR-0019](0019-authentication-with-better-auth.md): `Lax`, so the cookie survives the OAuth callback redirects);
- OAuth and OIDC redirect URIs are on one stable public URL, which SEC-AUTH needs for its exact redirect allow list;
- the mobile app's configurable server address ([ADR-0007](0007-android-client.md)) is one base URL.

The product runs on **Docker Compose** for the MVP and on **Kubernetes** after it (SYS-K8S, [ADR-0001](0001-service-granularity.md)). On Kubernetes, the community **ingress-nginx** controller, long the default choice, was retired in March 2026: no more releases or security fixes. The Kubernetes project points to the **Gateway API** as the way forward; the Ingress API is frozen.

## Decision drivers

1. **Same tool and routing model on Compose and Kubernetes**: one configuration to learn, debug and defend, not two proxies.
2. **Maintained, with secure defaults**: TLS with automatic certificates, security headers, no dead project on the cluster side.
3. **Routes declared by each service**: adding a connector or a replica needs no edit to a central file (ENG-EXT spirit, SYS-K8S replicas).
4. **Run cost**: one container, a learning curve the team can absorb before the MVP.
5. **Observability**: standard metrics and structured access logs (SYS-OBS, SYS-HEALTH).

## Options compared

|                              | No proxy (`core` exposed) | Nginx                | Caddy                       | **Traefik**                         | HAProxy                    | Envoy                       |
| :--------------------------- | :------------------------ | :------------------- | :-------------------------- | :---------------------------------- | :------------------------- | :-------------------------- |
| 1. Compose and Kubernetes    | 🔴 Still needs an Ingress on K8s | 🔴 `nginx.conf` on Compose; on K8s ingress-nginx is retired, NGINX Gateway Fabric is another model | 🔴 Community ingress only, no mainstream Gateway API implementation | 🟢 **Docker labels + Gateway API (conformant)**, one binary | 🟡 Separate Ingress / Gateway controller with its own config | 🟡 Envoy Gateway on K8s, raw Envoy YAML on Compose |
| 2. Maintained, secure defaults | 🟡 TLS and headers in Node | 🟢 Mature, everything configured by hand | 🟢 **Automatic HTTPS**, best defaults | 🟢 ACME built in, headers middleware; Docker socket and dashboard need care | 🟢 Mature, by hand        | 🟢 Mature, by hand          |
| 3. Routes declared by each service | 🔴 One process          | 🔴 Central file, reload; caches upstream DNS unless configured | 🟡 Through a third-party plugin (`caddy-docker-proxy`) | 🟢 **Labels / HTTPRoute next to each service** | 🟡 DNS discovery, central file | 🟡 xDS, or a central file |
| 4. Run cost                  | 🟢 Nothing to add          | 🟢 Known by everyone | 🟢 Shortest config          | 🟡 Routers, services, middlewares to learn; verbose labels | 🟡 Verbose config         | 🔴 Steep, very verbose      |
| 5. Observability             | 🟡 App metrics only        | 🔴 `stub_status` + exporter | 🟢 Prometheus built in   | 🟢 **Prometheus, OpenTelemetry, JSON access logs** built in | 🟢 Prometheus built in | 🟢 Very rich stats and tracing |
| Static files (the SPA)       | 🟢 `@nestjs/serve-static`  | 🟢 Excellent         | 🟢 Excellent                | 🔴 None: the SPA needs its own container | 🔴 None                   | 🔴 None                     |

- **No proxy**: the cheapest for the MVP, but every concern of the proxy lands in `core` (TLS, static files, headers), webhooks to connectors must transit through `core`, and Kubernetes needs an Ingress or Gateway anyway. It postpones the decision instead of avoiding it.
- **Nginx**: the best-known option and the best static server. On Compose it resolves upstream hostnames once at startup, so a restarted container with a new IP breaks routing unless `resolver 127.0.0.11` and variables are used. On Kubernetes, the controller the team would naturally reach for is retired; F5's controllers are maintained but configured with their own CRDs, not with `nginx.conf`.
- **Caddy**: the simplest and safest by default (automatic HTTPS, `tls internal` for local runs, HTTP/3). It would be our pick for Compose only. It falls short on Kubernetes, and per-service discovery or rate limiting need third-party modules compiled into a custom image.
- **Traefik**: built for container platforms. The same binary reads Docker labels on Compose and `Gateway` / `HTTPRoute` objects on Kubernetes, and middlewares (headers, rate limit, retry, strip prefix) are shared concepts on both. It does not serve files, and its Docker discovery needs access to the Docker API.
- **HAProxy**: excellent performance and the finest rate limiting (stick tables). Configuration is verbose, there is no label discovery on Compose, and its Kubernetes controller is configured differently from `haproxy.cfg`.
- **Envoy**: the most powerful; Envoy Gateway is a reference Gateway API implementation. On Compose it means hand-written Envoy configuration, far beyond our needs.

### Weighted decision matrix

Scores go from 1 (poor) to 5 (best). Weights come from the decision drivers: **3** = must-have, **2** = important, **1** = nice to have. **Total = Σ (weight × score)**. The last row recomputes with every weight at 1, to check the result does not depend on the weights we chose.

Scoring rubric:

| Criterion                          | Weight | 1 means                                                                          | 3 means                                               | 5 means                                                                    |
| :--------------------------------- | :----: | :------------------------------------------------------------------------------- | :---------------------------------------------------- | :------------------------------------------------------------------------- |
| 1. Compose and Kubernetes          | 3      | Different product or configuration model per platform, or nothing on one of them | Exists on both with two configuration styles          | One routing model on both, only the provider changes                       |
| 2. Maintained, secure defaults     | 3      | Unmaintained, or insecure unless configured                                      | Maintained, everything configured by hand             | Maintained, with automatic HTTPS and secure defaults                       |
| 3. Routes declared by each service | 2      | One central file edited for every service                                        | Discovery by DNS, plugin or xDS, still partly central | Each service declares its route next to its definition (labels, HTTPRoute) |
| 4. Run cost                        | 2      | Steep to write and review                                                        | Concepts to learn, verbose configuration              | Nothing to add, or the shortest configuration                              |
| 5. Observability                   | 1      | Basic status page only                                                           | Metrics through an exporter or app-level only         | Prometheus, OpenTelemetry and access logs built in                         |

| Criterion                          | Weight | No proxy | Nginx | Caddy | **Traefik** | HAProxy | Envoy |
| :--------------------------------- | :----: | :------: | :---: | :---: | :---------: | :-----: | :---: |
| 1. Compose and Kubernetes          | 3      | 1        | 2     | 2     | **5**       | 3       | 3     |
| 2. Maintained, secure defaults     | 3      | 2        | 4     | 5     | **4**       | 4       | 4     |
| 3. Routes declared by each service | 2      | 1        | 1     | 3     | **5**       | 2       | 2     |
| 4. Run cost                        | 2      | 5        | 4     | 5     | **3**       | 2       | 1     |
| 5. Observability                   | 1      | 2        | 2     | 4     | **5**       | 4       | 5     |
| **Weighted total** (max 55)        |        | 23       | 30    | 41    | **48**      | 33      | 32    |
| Equal weights (max 25)             |        | 11       | 13    | 19    | **22**      | 15      | 15    |

Score notes:

- **Scope**: Static file serving is not scored: the SPA can always get its own container.
- **Compose and Kubernetes**: Traefik is the only option whose routing model (routers, services, middlewares) carries over unchanged; only the provider changes (5). HAProxy and Envoy exist on both sides but with two configuration styles (3). Nginx and Caddy are a different product, or a community project, on the cluster (2).
- **Secure defaults**: Caddy turns HTTPS on with no configuration (5). Traefik loses a point for the Docker socket it reads and the dashboard it can expose if misconfigured (4).
- **Run cost**: Traefik's labels are verbose and its concepts take a day to learn (3). Envoy's configuration is the hardest to write and review (1).
- **Routes declared by each service**: Traefik reads labels or `HTTPRoute` objects next to each service (5); Nginx edits a central file and reloads (1); Caddy needs the third-party `caddy-docker-proxy` plugin (3).
- **Observability**: Traefik has Prometheus, OpenTelemetry and JSON access logs built in (5); Nginx has only `stub_status` plus an exporter (2).

**Limit of this result**: Traefik leads Caddy by 7 points, on Compose and Kubernetes (+9) and per-service routes (+4). Caddy wins on secure defaults and run cost, but with Caddy we would run a second, different proxy on Kubernetes. No single weight change from 3 to 1 on any criterion makes another option win, and equal weights agree (22 to 19).

## Decision

Traefik v3 (pinned minor version), as the only service with published ports.

| Topic | Rule |
| ----- | ---- |
| Entry points | `web` (`:80`) redirects to `websecure` (`:443`). Locally, `http://localhost` is allowed for development; the defense deployment is HTTPS only. |
| Routing on Compose | **Docker provider** with `exposedByDefault: false`: a container is public only if it carries `traefik.enable=true` and its own router labels. |
| Routing on Kubernetes | **Gateway API provider**: one `Gateway` owned by the platform, one `HTTPRoute` per public service, in that service's manifests. |
| Routes | The table in [Context](#context). `/api` is **not** stripped: `core` serves under the same prefix, so OpenAPI paths match public URLs. |
| Web client | Built into its own image, a small unprivileged static file server with an SPA fallback to `index.html`. It is only reachable through Traefik. The server image is chosen with the web Dockerfile. |
| TLS | Compose: Traefik's ACME resolver (Let's Encrypt) when a public domain is set, default certificate otherwise. Kubernetes: **cert-manager** issues certificates for the `Gateway`, because Traefik's open-source ACME does not share certificates between replicas. |
| Headers | One `security-headers` middleware on every router: HSTS, `X-Content-Type-Options`, `Referrer-Policy`, frame denial. HSTS `max-age` comes from `HSTS_SECONDS`: `0` for local runs, `31536000` on the defense deployment. HSTS on `localhost` would force HTTPS on every local port, including the Vite dev server on 5173. The CSP of the web client is set by the web image, where it can be tested with the app. |
| Client IP | Traefik overwrites `X-Forwarded-*` from the internet (no trusted IPs on the entry point). `core` trusts forwarded headers **only** from the proxy network (Fastify `trustProxy`). |
| Rate limits | A coarse per-IP `rateLimit` middleware at the edge as a flood guard. The SEC-AUTH limits (per account, `429` with a retry signal, logged attempts) stay in `gateway`, which knows who is logging in. |
| Body size | Enforced by **each service, not by Traefik**. `core` and connectors rely on Fastify's `bodyLimit` (1 MiB default), raised per route where needed (e.g. AI-MULTIMODAL uploads); no app-wide large `bodyLimit`. Traefik has no entry point body limit, and its `buffering` middleware would hold every body in memory or on disk before forwarding: no streaming, memory or disk used on the proxy, a tmpfs on a read-only container, and a second limit to keep in sync with the services. Same split as rate limits: a coarse guard at the edge (timeouts), precise rules in the service. |
| Health | Traefik's `ping` endpoint on an internal entry point, used by Compose and Kubernetes probes. Routers send traffic only to containers whose health check passes. |
| Observability | Prometheus metrics on an internal entry point, JSON access logs without `RequestPath` or headers (SYS-OBS). |
| Dashboard | Off on public entry points (`api.insecure: false`, no public router). Reachable with `kubectl port-forward` or on a local-only port in Compose. |

## Security

The proxy is the only component reachable from the internet. It concentrates two risks: **what it lets through** and **what it can reach**. The second one is specific to Traefik on Docker: label discovery reads the Docker API, and full access to the Docker socket is root on the host.

| Aspect           | Content |
| ---------------- | ------- |
| Attack surface   | Ports 80 and 443. Removes direct exposure of `core`, the web server and connectors. Adds the proxy itself and, on Compose, its access to the Docker API. |
| What we get      | TLS termination with automatic certificates, HTTP → HTTPS redirect, opt-in exposure (`exposedByDefault: false`), headers and rate-limit middlewares, timeout settings on entry points. One origin removes CORS between the web client and the API. |
| What we must do  | **Docker socket**: never mounted into Traefik. Traefik talks to a **socket proxy** container that allows only read calls on containers and networks; the socket proxy is on an internal network with no published port. It is `wollomatic/socket-proxy` with a regex allow list of the `GET` calls Traefik needs (`_ping`, `version`, `events`, container and network inspection); any other method or path is refused (`405` / `403`). It runs as uid 0 with no capabilities, so it can open the root-owned socket on any host without knowing the host's `docker` group id. **Dashboard and metrics** on internal entry points only. **Forwarded headers**: Traefik drops client-supplied `X-Forwarded-For`; `core` trusts it only from Traefik, so rate limits and audit logs see the real client IP. **Access logs** drop the `RequestPath` field (it contains the query string, and an OAuth `code` lives there) and all request headers; router name, service, host, method, status and timings are kept, which is enough to tell which route was hit. **Timeouts** on `web` and `websecure` (responding timeouts: read, write, idle). **Non-root** container: Traefik runs as uid 65532 with `cap_drop: [ALL]`, `read_only` and `no-new-privileges`, and still binds 80/443 because Docker (20.10+) sets `net.ipv4.ip_unprivileged_port_start=0` in containers. Rootless Docker or a cluster may differ; on Kubernetes the Service maps 80/443 to unprivileged container ports. **Secrets as files on Compose**: services receive secrets through Compose `secrets:` (mounted files, read with `*_FILE` variables), not environment variables, so container inspect does not expose them (SYS-SECRETS). **Pinned image** and dependency scan with the rest of the stack (SEC-DEPS). |
| Residual risks   | A Traefik vulnerability exposes every route at once. The socket proxy still lets Traefik inspect containers: names, labels and **environment variables**. A compromised Traefik can read any secret passed to a container through its environment. Kubernetes does not have this problem: Traefik reads `Gateway` / `HTTPRoute` objects, Services and EndpointSlices through a read-only service account and never reads pods, so it cannot see their environment. Its role does include read access to Secrets, which it needs for the TLS certificates referenced by the `Gateway`; we limit it to the `Gateway`'s namespace, where only certificate Secrets live. On Compose, traffic behind the proxy is plain HTTP on the Docker network. The edge rate limit is per IP: clients behind one NAT share a budget, and a distributed attacker is not stopped by it. An oversized request body crosses the internal network before the service refuses it. |
| Related features | SEC-AUTH (stable redirect URIs, client IP for rate limits), SEC-SSRF (unrelated: outbound calls do not go through this proxy), SYS-K8S, SYS-HEALTH, SYS-OBS, SYS-SECRETS, SEC-DEPS. |

## Consequences

**Good**

- One public origin: no CORS for the web client, strict cookies, one URL for OAuth callbacks and for the mobile app.
- The same routing concepts and middlewares on Compose and Kubernetes; moving to the cluster changes the provider, not the design.
- A connector that later receives webhooks declares its own route; nothing central changes.
- Built-in metrics and access logs give SYS-OBS an edge view for free.

**Bad**

- Traefik does not serve files: the web client needs its own small server container.
- Routes live in two formats (Compose labels, `HTTPRoute` manifests) that must be kept in sync until Compose is only a local tool.
- One more component on the request path, and a socket proxy container on Compose.
- Traefik is less familiar to the team than Nginx; label syntax errors fail silently (the route simply does not appear) and must be checked on the dashboard.
- Access logs no longer show the exact path; per-path debugging uses `core`'s own logs.
- Because label discovery needs container inspect, secrets on Compose must be passed as files, not environment variables.

## Confirmation

- [ ] **Single entry**: `docker compose ps` shows published ports only on Traefik; `core`, the web server, RabbitMQ and PostgreSQL are unreachable from the host.
- [ ] **Routing**: `/` serves the SPA, a deep link (`/workflows/42`) returns `index.html`, `/api/...` and `/about.json` reach `core`, an unknown path returns 404 from the proxy.
- [ ] **Opt-in exposure**: a new container without `traefik.enable=true` gets no route.
- [ ] **New connector**: adding a route for a connector touches only that connector's Compose service (or its `HTTPRoute`).
- [ ] **Headers**: responses carry `X-Content-Type-Options` and `Referrer-Policy`; on the defense deployment (not locally) they also carry HSTS and HTTP redirects to HTTPS.
- [ ] **Client IP**: a request with a forged `X-Forwarded-For` is logged by `core` with the real client IP.
- [ ] **Logs**: after an OAuth callback, Traefik's access log contains no `code` or token.
- [ ] **Socket**: the Traefik container has no `/var/run/docker.sock`; the socket proxy refuses `POST` calls.
- [ ] **Secrets**: `docker inspect` of `core` and of each connector shows no secret value in `Config.Env`.
- [ ] **Dashboard**: the dashboard and metrics are not reachable on ports 80/443.
- [ ] **Kubernetes**: the same routes work through a `Gateway` and `HTTPRoute`s, and survive deleting one `core` pod.

## Revisit when

- Kubernetes (SYS-K8S) is dropped from the selected features: Caddy becomes the better fit for Compose only.
- The defense cluster imposes its own Gateway API implementation: keep the `HTTPRoute`s, drop Traefik on the cluster.
- A route needs a hard edge limit on body size: add a `buffering` middleware on that router only.
- Secrets cannot be moved to files for some service: switch Compose routing to Traefik's file provider (routes in one YAML file, no Docker API access, no socket proxy), at the cost of editing a central file for each new connector.
- Edge needs grow beyond routing (per-client quotas, API keys): consider moving those into `gateway` first, an API gateway product second.

## Related

- [ADR-0001: Service granularity](0001-service-granularity.md) (`gateway` role, public exposure), [ADR-0002: Back-end framework](0002-backend-framework.md) (CORS, headers), [ADR-0006: MVP service split](0006-mvp-service-split.md), [ADR-0007: Android client](0007-android-client.md) (server address).
- [MVP scope](../mvp.md).
- Kubernetes: [Ingress NGINX retirement](https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/).
- Traefik: [Kubernetes Gateway API provider](https://doc.traefik.io/traefik/reference/install-configuration/providers/kubernetes/kubernetes-gateway/), [Docker provider](https://doc.traefik.io/traefik/reference/install-configuration/providers/docker/).
- Requirements: [CLAUDE.md](https://github.com/Matt4401/area/blob/main/CLAUDE.md).
