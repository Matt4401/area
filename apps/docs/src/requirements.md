# Requirements

The common base every group delivers, summarised from the Epitech **AREA** subject. It records requirements, not decisions: technical choices live in the [ADRs](/adr/). The MVP slice is in [MVP scope](/mvp); milestones, quantities and documentation deliverables are in [Milestones](/project-management/milestones).

## Users and authentication

- Create and confirm an account, authenticate.
- Local authentication (username + password).
- Authentication through an external identity provider with **OpenID Connect**.
- Delegated access to services via the service's own mechanism (usually **OAuth 2.0**); delegated credentials are stored so hooks can run unattended.
- OIDC = *who the user is*. OAuth 2.0 = *what the app may do on the user's behalf*. Keep them distinct.
- How external identities link to local users and the lifecycle of delegated credentials must be documented.

## Services, Actions, REActions

- Each Service offers at least one Action and one REAction (≥ 2 components).
- An **Action** is an event the product detects; detecting it is the job of a **hook**.
- A **REAction** is a task the product performs in a service.
- The catalogue is declared by the server and exposed to clients (no hard-coded catalogue in clients).
- Connectors are valued for the real use case they enable, not for the count.

## Workflows

- A workflow is a chain of nodes walked in order once the Action fires. An AREA (one Action → one REAction) is the smallest workflow.
- Node kinds: **trigger** (the Action), **reaction** (a REAction), optional **condition** (two branches).
- Structural rules:
  - the normal chain is linear;
  - a condition has exactly two successors;
  - at most one condition, never nested;
  - branches terminate the workflow and never merge;
  - workflows without a condition, or with a single reaction, are valid;
  - the engine must demo a meaningful workflow with **≥ 4 reaction nodes**, but the data model must not cap reactions at four.
- Structural validity is checked **when the workflow is saved**.
- Unspecified points (e.g. is an empty branch valid?) are group decisions: document and apply them consistently. The workflow model (graph shape, ids, conditions, validation, storage) is decided in [ADR-0022](adr/0022-workflow-model.md); an empty branch is valid.
- Every workflow offered must save the user real time or effort.

## Data between nodes

- Nodes reference earlier results with key paths, e.g. `{{ trigger.subject }}`, `{{ node_2.file_id }}`.
- Each node type declares the keys it may publish.
- References to undeclared keys are rejected at save time.
- Missing values at runtime are handled deterministically, following a documented model ([ADR-0024](adr/0024-run-model.md)).
- Substitution replaces data only and **never evaluates user-supplied code**.

## Hooks

- Detect Actions and start workflows with no client open.
- Must not treat the same occurrence as a new event forever (deduplication).
- Event identification, scheduling and persistence are architecture decisions to document. See [ADR-0025](adr/0025-hooks-polling-and-event-identification.md).

## Clients

- Clients do presentation and interaction; business logic lives on the server.
- **Builder** (where workflows are assembled, including data mapping) is **web only**. Its form is free but justified.
- Mobile lists workflows, enables/disables them and shows what they did. No building on mobile.
- Mobile targets Android and lets the user configure the server address. iOS is an optional bonus.
- Both clients meet **WCAG AA**, with a committed accessibility audit report (what, which tool, which screens, fixed, left unfixed and why).
- Both clients are usable in **at least two languages** on the whole main flow (registration → AREA creation).
- Full-stack frameworks mixing client and server in one codebase are strongly discouraged.

## Server API

- Server serves an **OpenAPI** description of its HTTP API plus a browsable UI.
- It is the contract between client and server developers: covers every endpoint clients call, error responses included.
- A test fails when implementation and OpenAPI description disagree.
- A machine-readable **service discovery** endpoint (`about.json`-style) exposes Services, Actions, REActions with identifiers, descriptions and parameters. Its schema is documented, versionable and consistent with what clients offer.

## Build and run

- The whole product is reproducibly buildable and runnable with **Docker Compose** (container decomposition is free).
- The stack makes the server and web client reachable locally and produces an installable Android app.
- Documentation states the commands and resulting endpoints/artifacts.
