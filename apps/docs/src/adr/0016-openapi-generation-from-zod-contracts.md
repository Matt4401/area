---
status: proposed
date: 2026-12-08
decision-makers: AREA team
supersedes: —
superseded-by: —
---

# ADR-0016: OpenAPI generation from Zod contracts

> **Decision:** **`nestjs-zod`** with `@nestjs/swagger` builds the OpenAPI document from the Zod schemas of `@area/contracts`. `core` serves it at `/api/openapi.json` and a **Scalar** reference UI at `/api/docs`.
> **Why:** the schema that validates a payload is the one that documents it, so the spec cannot drift from the types, and `@nestjs/swagger` already builds the document from routes and tags. Scalar renders it with a modern, searchable reference that includes a request client.

## Context

The server must serve an OpenAPI description of its HTTP API with a browsable UI, covering every endpoint and error response, and a test must fail when implementation and description disagree (issue #82, epic #38). `@area/contracts` holds the request and response shapes as Zod schemas (issue #54), written by hand and never derived from database rows ([ADR-0005](0005-orm.md)). The adapter between those schemas and OpenAPI was left open there.

`core` serves the `/api` prefix itself (Nest global prefix), so spec paths are the public URLs ([ADR-0012](0012-reverse-proxy.md)): no proxy rewrite to keep in sync with a `servers` entry.

## Decision drivers

1. **One source of truth**: a schema is written once and drives types, validation and documentation.
2. **Spec paths equal public URLs**, without a proxy rewrite.
3. **Works with our stack today**: Nest 12 on Fastify, Zod 4.
4. **Little glue to maintain** per endpoint.

## Options compared

|                       | **`nestjs-zod` + `@nestjs/swagger`**                   | Hand-rolled `z.toJSONSchema`                   | `class-validator` DTOs + `@nestjs/swagger`  |
| :-------------------- | :----------------------------------------------------- | :--------------------------------------------- | :------------------------------------------ |
| One source of truth   | 🟢 **Zod schema from contracts**                       | 🟢 Zod schema from contracts                   | 🔴 Second set of classes beside contracts   |
| Routes, tags and UI   | 🟢 **`@nestjs/swagger` builds the document, Scalar renders it**                       | 🔴 We build the document ourselves (Scalar still renders it)      | 🟢 `@nestjs/swagger` does it                |
| Nest 12 and Zod 4     | 🟡 Works in our spike; peer ranges stop at Nest 11     | 🟢 Zod only                                    | 🟢 Supported                                |
| Glue per endpoint     | 🟢 **One `createZodDto` line**                         | 🔴 Path, params and responses written by hand  | 🟡 Decorators on every property             |
| Browser-usable types  | 🟢 Contracts stay plain Zod                            | 🟢 Contracts stay plain Zod                    | 🔴 Classes and decorators in the web bundle |

Spike (this PR): `nestjs-zod` 5.6.0 and `@nestjs/swagger` 12.1.3 on Nest 12.6 and Fastify produce a valid document with `/api/ping` and its `HealthResponse` schema, and serve the UI under the global prefix. Only the peer dependency ranges (Nest 10 and 11) are out of date. The UI is `@scalar/nestjs-api-reference` with `withFastify`, fed the cleaned document; it replaces Swagger UI, which `@nestjs/swagger` would otherwise serve (and which needed `@fastify/static`).

## Decision

`nestjs-zod` and `@nestjs/swagger`. A DTO is `class X extends createZodDto(schemaFromContracts) {}` next to the controller; `@ApiOkResponse` and friends describe responses; `cleanupOpenApiDoc` converts the Zod schemas in the final document. A test in `apps/core` fetches the spec, calls every documented parameterless `GET` and validates each real response against its documented schema with Ajv, and checks that a mismatching body is rejected.

## Security

| Aspect           | Content                                                                                                                                  |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Attack surface   | `/api/openapi.json` and `/api/docs` list every endpoint to anonymous visitors; the UI page loads Scalar's browser bundle from jsDelivr |
| What we get      | One validated schema per payload, so the documented contract is the enforced one once `ZodValidationPipe` is on the inputs               |
| What we must do  | Keep the UI behind the same Traefik middlewares as the API; the Scalar bundle URL is pinned to an exact version in `create-app.ts` (no Subresource Integrity yet); disable or protect it on a public host if the endpoint list is sensitive; `@scarf/scarf` install telemetry is blocked in `pnpm-workspace.yaml` |
| Residual risks   | The UI needs jsDelivr to be reachable (keep a recorded demo); a compromised CDN would run script on the API origin; request validation is not wired yet (no input endpoints exist); `nestjs-zod` is a small third-party package outside Nest's compatibility promise |
| Related features | SEC-DEPS                                                                                                                                 |

## Consequences

- Endpoints declare their schema from `@area/contracts`; adding one is a DTO line plus Swagger decorators, and the drift test covers it automatically if it is a parameterless `GET`. Endpoints with parameters or a body need their own cases.
- A Nest or Zod major upgrade must be checked against `nestjs-zod` first. If it lags, the fallback is the hand-rolled option, and this ADR is superseded.
- Request validation (`ZodValidationPipe`) and error response schemas arrive with the first endpoint that takes input.
- Adds `nestjs-zod`, `@nestjs/swagger` and `@scalar/nestjs-api-reference` to `core`, and `ajv` as a dev dependency for the drift test.
