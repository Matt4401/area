---
status: accepted
date: 2026-12-13
decision-makers: AREA team
supersedes: —
superseded-by: —
---

# ADR-0020: Service catalogue and about.json

> **Decision:** each connector describes its Service, Actions and REActions in a **manifest** with **in-house parameter descriptors** and **typed outputs**, published at startup. `core` keeps the last manifest of each connector in a **`catalog` database**, marks a connector unavailable when its **heartbeat** stops, and serves the result at **`GET /api/about.json`**, versioned by a `schemaVersion` field.
> **Why:** web and Android must build their lists and forms from the server alone (service discovery, ENG-EXT). A closed set of parameter types is the shape both clients can render and the server can validate, and storing manifests lets the catalogue survive a `core` restart and show a connector that is down instead of losing it.

## Context

The subject asks for a machine-readable description of the Services, Actions and REActions available to clients, with identifiers, descriptions and parameters, documented, versionable and consistent with what the clients offer ([requirements](../requirements.md)). ENG-EXT adds that a new Action or REAction appears in `about.json` without a second hard-coded catalogue nor a change to the payload shape, and that every node declares the keys it may publish, so that references such as `{{ trigger.title }}` can be checked when a workflow is saved.

Connectors are separate services that reach `core` through RabbitMQ only ([ADR-0008](0008-message-broker.md)). Each already publishes a placeholder manifest (`name`, lists of action and reaction names) to `core.catalog` at startup, which `core` only logs (issue #115). The clients are in English and French. The decisions below were taken in the grill of epic #29.

## Decision drivers

1. **Clients render forms from the catalogue alone**, on the web (Vue) and on Android (Compose), with no per-service code.
2. **The server validates saved parameters and references** against the same description.
3. **The description carries what a form needs**: translated labels, help text, choices, options read from the user's account, parameters that depend on others.
4. **A visible, versionable contract**: what a connector may declare is a schema in `@area/contracts`; extending it is a deliberate change.
5. **Little work for a connector author.**

## Options compared

How a node describes its parameters drives everything else: the clients' form renderers, the save-time validation and the shape of `about.json`.

- **In-house descriptors** (chosen): a list of parameters, each with a type from a closed set (`string`, `text`, `number`, `boolean`, `select`, `datetime`, `duration`) and the fields that type allows.
- **JSON Schema**: each node publishes a JSON Schema of its parameters, generated from the connector's Zod schema with `z.toJSONSchema`.
- **Both**: descriptors for the forms, plus a JSON Schema for validation.
- **Keep the placeholder**: nodes are bare identifiers, the clients know the parameters of each node.

### Weighted decision matrix

Scores go from 1 (poor) to 5 (best). Weights come from the decision drivers: **3** = must-have, **2** = important, **1** = nice to have. **Total = Σ (weight × score)**. The last row recomputes with every weight at 1, to check the result does not depend on the weights we chose.

| Criterion | Weight | 1 means | 3 means | 5 means |
| :-- | :-: | :-- | :-- | :-- |
| 1. Clients render forms from it | 3 | Clients need per-node code | Clients interpret an open-ended format, unsupported parts fail at run time | One widget per type from a closed list |
| 2. Server validates saved parameters | 3 | Nothing to validate against | A validator we build from the description, one rule per type | An existing library validates it as is |
| 3. Carries form metadata | 3 | Identifiers only | Titles only; translations, choices from the account and dependencies need extensions | Translations, help, choices, dynamic options and dependencies are fields of the format |
| 4. Visible, versionable contract | 2 | Two descriptions that can disagree | One description, but any value of an open format is accepted | One closed schema in `contracts`; a new type is a schema change |
| 5. Connector author effort | 1 | Two descriptions to write and keep in step | One description written by hand | Nothing to write |

| Criterion | Weight | **In-house descriptors** | JSON Schema | Both | Keep the placeholder |
| :-- | :-: | :-: | :-: | :-: | :-: |
| 1. Clients render forms from it | 3 | **5** | 2 | 5 | 1 |
| 2. Server validates saved parameters | 3 | **4** | 5 | 5 | 1 |
| 3. Carries form metadata | 3 | **5** | 2 | 4 | 1 |
| 4. Visible, versionable contract | 2 | **5** | 2 | 2 | 3 |
| 5. Connector author effort | 1 | **4** | 4 | 2 | 5 |
| **Weighted total** (max 60) | | **56** | 35 | 48 | 20 |
| Equal weights (max 25) | | **23** | 15 | 18 | 11 |

Score notes:

- **Clients render forms from it**: JSON Schema allows `oneOf`, `allOf`, `$ref`, conditional schemas and patterns; a client must pick a subset and fail on the rest, with no form library shared by Vue and Compose. The placeholder leaves every form to the clients, which is the hard-coded catalogue ENG-EXT forbids.
- **Server validates saved parameters**: JSON Schema is validated by Ajv as is. Descriptors need a function that turns them into a Zod schema, one rule per type, written once in `contracts`.
- **Carries form metadata**: JSON Schema has `title` and `description` only; translations, options read from the user's account and `dependsOn` would be `x-` extensions that nothing checks.
- **Visible, versionable contract**: with "Both", the descriptors and the JSON Schema are two descriptions of the same parameters that can disagree.

**Limit of this result**: in-house descriptors lead "Both" by 8 points, resting on the versionable contract and the form metadata. Lowering any single weight from 3 to 1 keeps them first (lowest margin: 46 to 38 or 40); equal weights agree, 23 to 18. The cost is a validator and two renderers we own, one per type, so the set of types stays closed.

## Decision

### Manifest

A connector publishes `manifest.v1` to `core.catalog` at every startup. It replaces the placeholder of the same name: nothing published it outside development.

- **Service**: `name` (id, kebab-case), `version` (semver of the connector), `displayName`, `description`, `color`, optional `icon` (SVG, 16 KB at most) and `auth` (`none`, or `oauth2` with its scopes).
- **Nodes**: `actions` and `reactions`, each node with an `id` of the form `<service>.<name>`, `label`, `description`, optional `deprecated`, `params` and `outputs`.
- **Parameters**: a list of descriptors, each with a `key`, `label`, optional `description`, `required` and one `type`: `string`, `text`, `number`, `boolean`, `select`, `datetime` or `duration`. A `select` has either fixed `options` or `source: 'dynamic'` with an optional `dependsOn` list of other parameter keys; its options are read from the user's account when the form opens (issue #170).
- **Outputs**: every node declares the keys it may publish, each with a `key`, a `type` (`string`, `number`, `boolean`, `datetime`) and a `label`. A key may be marked `sensitive`: the engine redacts it before storing a run ([ADR-0024](0024-run-model.md)). A node that publishes nothing declares an empty list.
- **Texts**: every user-facing text is `{ en, fr? }`; clients fall back to `en`.

### Storage and availability

`core` gets a `catalog` database, with its owner and runtime roles ([ADR-0004](0004-persistence.md)). A received manifest replaces the stored one for that service: a node missing from the new manifest is gone, and the workflows that use it become invalid (their handling belongs to the workflow epics). A connector announces a removal ahead with `deprecated: true`.

Each connector publishes `connector.heartbeat.v1` every 30 seconds from `connector-kit`. `catalog` records the time of the last heartbeat or manifest; a service is `available: false` after three missed intervals. It stays listed with its nodes, so clients can grey it out and workflows can still be edited.

| Storage | Survives a `core` restart | Keeps a connector that is down | Cost |
| :-- | :-- | :-- | :-- |
| **`catalog` database** | **Yes** | **Yes, last manifest** | **One database, its roles, a migration** |
| In memory, connectors republish on request | Empty until they answer | No | A broadcast message and a request flow |
| In memory, connectors republish periodically | Empty for up to one period | No | Larger periodic messages |

### about.json

`GET /api/about.json`, served by the `catalog` module under the API prefix ([ADR-0012](0012-reverse-proxy.md)) and described in the OpenAPI document ([ADR-0017](0017-openapi-generation-from-zod-contracts.md)). It lists every stored service with its nodes, `available`, `lastSeenAt` and an `iconUrl` instead of the SVG. The document carries `schemaVersion: 1`. A compatible change (a new optional field, a new parameter type behind a schema change) keeps the version; a breaking change moves to 2 and keeps serving version 1 while web and Android migrate. The manifest follows the same rule, like every message ([ADR-0008](0008-message-broker.md)).

The workflow module reads the catalogue through a read-only `CatalogReader` service exported by `catalog` ([ADR-0019](0019-core-module-imports-use-a-package-json-imports-alias.md)), not through the HTTP endpoint, so it can become a remote call if `catalog` leaves `core`.

### Icons

An SVG from a connector can carry scripts. `core` sanitizes it on receipt with an allow-list of elements and attributes (no `script`, no event handler, no `foreignObject`, no external reference) and serves it at `/api/catalog/icons/<service>.<hash>.svg` with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`, `X-Content-Type-Options: nosniff` and an immutable cache. A Material icon name was rejected because it cannot show a service's own logo, and a PNG because it blurs at large sizes.

### Documentation

The shapes, types, versioning rules and the behaviour when a connector is down are documented in the [about.json reference](../reference/about-json.md); the Zod schemas in `@area/contracts` are the source of truth.

## Security

| Aspect              | Content |
| ------------------- | ------- |
| Attack surface      | A new public, unauthenticated endpoint (`/api/about.json`) and served icons; content from connectors reaches the clients. |
| What we get         | Strict Zod schemas reject unknown fields and wrong types in manifests; RabbitMQ permissions let only provisioned users publish to `core.catalog` ([ADR-0008](0008-message-broker.md)). |
| What we must do     | Sanitize icons and serve them with a CSP (issue #169); render texts as text, never HTML, on both clients; bound the manifest and icon sizes. Connectors set the AMQP `user-id` property, which RabbitMQ checks against the connection's user, and `catalog` accepts a manifest or heartbeat for service `x` only from user `connector-x` (issue #167). |
| Residual risks      | `about.json` reveals which connectors run and their versions. A compromised connector can still change its own Service's texts and nodes. |
| Related features    | ENG-EXT, SYS-HEALTH |

## Consequences

- Adding a connector updates `about.json` with no change in `core` or in the clients.
- The set of parameter types is closed: a new type means a change in `contracts`, a validator rule and a renderer on each client.
- One more database and its roles in Compose.
- Connectors publish one small message every 30 seconds each.

## Confirmation

- [ ] A scaffolded connector appears in `about.json` after `docker compose up`, with no change in `core` (issues #167, #169).
- [ ] Restarting `core` keeps the catalogue (issue #167).
- [ ] Stopping a connector makes it `available: false` within three heartbeat intervals (issue #168).
- [ ] An icon with a script is served without it (issue #169).
