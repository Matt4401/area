---
status: proposed
date: 2026-12-08
decision-makers: AREA team
supersedes: —
superseded-by: —
---

# ADR-0017: API reference UI

> **Decision:** **Scalar** (`@scalar/nestjs-api-reference`) renders the OpenAPI document at `/api/docs`, with its browser bundle **served by `core` itself**.
> **Why:** it is the only candidate with an official NestJS-on-Fastify integration and a built-in request client under a permissive licence, and its prebuilt bundle can be self-hosted so the page makes no request to a third party.

## Context

[ADR-0016](0016-openapi-generation-from-zod-contracts.md) builds the OpenAPI document from the Zod contracts. The server must also offer a browsable UI of it (the contract between client and server developers, issue #82). `@nestjs/swagger` serves Swagger UI by default, which is the baseline to beat, not a given.

The page is served from the API origin, so any script it loads runs with that origin's rights. That makes where the bundle comes from part of the decision, not a detail.

## Decision drivers

1. **Fits NestJS on Fastify** with little glue, on Nest 12.
2. **Self-hostable**: no runtime request to a CDN or another third party (security, offline demos and CI).
3. **Try-it client**: a developer can call an endpoint from the page, which is what makes the spec useful while building clients.
4. **Licence and maintenance**: permissive licence, recent releases, real adoption.
5. **Footprint** in the production image.

## Options compared

|                      | **Scalar**                                                     | Swagger UI (`@nestjs/swagger` default)                  | Redoc                                          | Stoplight Elements                        | RapiDoc                                  |
| :------------------- | :------------------------------------------------------------- | :------------------------------------------------------ | :--------------------------------------------- | :---------------------------------------- | :--------------------------------------- |
| NestJS on Fastify    | 🟢 **Official plugin, `withFastify` option**                   | 🟢 Built into `@nestjs/swagger`; needs `@fastify/static` | 🟡 Hand-written HTML page                      | 🟡 Hand-written HTML page                 | 🟡 Hand-written HTML page                |
| Self-hostable        | 🟢 **One prebuilt 4.8 MB file, no chunk, no external request** | 🟢 Served by `@nestjs/swagger`                          | 🟢 Standalone bundle                           | 🟢 Web component bundle                   | 🟢 One file                              |
| Try-it client        | 🟢 **Built in**                                                | 🟢 Built in ("Try it out")                              | 🔴 Not in the open-source edition              | 🟢 Built in                               | 🟢 Built in                              |
| Licence              | 🟢 MIT                                                         | 🟢 Apache-2.0                                           | 🟢 MIT                                         | 🟢 Apache-2.0                             | 🟢 MIT                                   |
| Adoption (npm, week) | 🟢 2.7 M (`@scalar/api-reference`)                             | 🟢 20.7 M (`swagger-ui-dist`)                           | 🟢 1.9 M                                       | 🟡 0.11 M                                 | 🟡 0.10 M                                |
| Footprint            | 🟡 Large dev tree (+268 MB); the runtime needs only the file   | 🟡 13 MB package                                        | 🟢 4.5 MB package                              | 🟢 2.8 MB package                         | 🟢 2.3 MB package                        |
| Reading experience   | 🟢 **Searchable, three sections, dark mode**                   | 🟡 Dense, long page for many endpoints                  | 🟢 Three-panel, read-only                      | 🟢 Sidebar layout                         | 🟢 Compact, themeable                    |

Facts from the npm registry on 2026-12-08: latest versions, licences and weekly downloads as above, all published within the previous three weeks. The reading-experience and try-it rows come from each project's documentation, not from our own comparison. Only Swagger UI (the baseline, in an earlier commit of this PR) and Scalar were run in our stack; Redoc, Elements and RapiDoc were not spiked, because none has a NestJS integration and they would add the same HTML glue we avoid with Scalar.

Measured in this repository: Scalar's `standalone.js` is a single 4.8 MB file with no chunks, and `@scalar/api-reference` adds about 268 MB of `node_modules` to a production install (102 MB to 370 MB), because it declares the dependencies of its whole Vue application.

## Decision

Scalar through `@scalar/nestjs-api-reference`, with the bundle self-hosted:

- `@scalar/api-reference` is a **devDependency**. `pnpm assets` (run by `build` and `test`) copies its `standalone.js` to `apps/core/assets/` (gitignored), so the image ships the 4.8 MB file and not the 268 MB tree.
- `core` serves the file at `/api/scalar.<content hash>.js`, `immutable`, and the page's single `<script>` points to it. No CDN, no third-party font (`withDefaultFonts: false`), no telemetry (`telemetry: false`). The Scalar cloud and promo controls (Share, Generate SDK, Deploy, email signup, Ask AI, MCP) are off too: `showDeveloperTools: 'never'`, `agent` and `mcp` disabled. Scalar shows them by default on localhost and they point at its own services.
- Tests fail if the page references any external `http(s)` URL or more than one script, or if the options above are removed from the page's Scalar configuration.

## Security

| Aspect           | Content                                                                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Attack surface   | `/api/docs` and the bundle are public; the page runs a 4.8 MB third-party script on the API origin                                                                                                           |
| What we get      | No CDN: a compromised CDN cannot inject script. The URL carries a content hash, so a changed file is a visible change. The page works offline                                                              |
| What we must do  | Bump `@scalar/api-reference` deliberately (exact version in `package.json`) and review its changelog; SEC-DEPS scanning covers it. Keep the page behind the same Traefik middlewares as the API              |
| Residual risks   | The bundle is still third-party code on the API origin (supply chain of the npm package). No Content-Security-Policy on `/api/docs` yet; Scalar needs inline styles and scripts, so a strict policy needs a nonce |
| Related features | SEC-DEPS                                                                                                                                                                                                     |

## Consequences

- Swappable: the UI only reads `/api/openapi.json`. Replacing Scalar means changing `create-app.ts` and the `assets` script, not the spec.
- `pnpm test` and `pnpm build` in `apps/core` run `pnpm assets` first; a missing `assets/scalar.js` means that step was skipped.
- A Scalar upgrade changes the bundle hash and so the URL; browsers fetch the new file once.
- If the dev dependency tree becomes a problem (install time, SEC-DEPS noise), the fallback is committing the bundle to `apps/core/assets/` or switching to Redoc, and this ADR is superseded.
