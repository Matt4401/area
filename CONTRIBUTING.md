# Contributing to AREA

This guide gets you from a fresh clone to a merged pull request. Team rules (commits, branches, PRs, board) live on the documentation site under [Project management](apps/docs/src/project-management/index.md); this page links to them rather than repeating them.

> Adding a Service starts with [Connectors](#connectors): `pnpm new-connector <name>`. The guide for Actions, REActions and workflow nodes comes with their interfaces (#36, #37).

## 1. Prerequisites

| Tool | Version | Why |
| --- | --- | --- |
| [Node.js](https://nodejs.org/) | 26 or later, pinned in [.nvmrc](.nvmrc) | `pnpm install` refuses an older Node (`engineStrict` in [pnpm-workspace.yaml](pnpm-workspace.yaml)) |
| [pnpm](https://pnpm.io/) | 12.23.0, pinned with `packageManager` in [package.json](package.json) | Workspace package manager |
| [Git](https://git-scm.com/) | any recent | |
| [Claude Code](https://code.claude.com/) | latest | **Strongly recommended**, see [section 4](#4-claude-code-strongly-recommended) |

```sh
nvm use            # or any tool that reads .nvmrc
corepack enable    # provides the pinned pnpm
```

## 2. Install

```sh
git clone git@github.com:Matt4401/area.git
cd area
pnpm install
```

`pnpm install` also runs the root `prepare` script, which installs the Git hooks below.

## 3. Git hooks

Hooks are managed by [lefthook](https://lefthook.dev/) and configured in [lefthook.yml](lefthook.yml).

| Hook | Runs |
| --- | --- |
| `commit-msg` | commitlint: the message must follow [Conventional Commits](apps/docs/src/project-management/commits.md) |
| `pre-commit` | Prettier check and ESLint on staged files |
| `pre-push` | `pnpm typecheck` |

Never bypass them with `--no-verify`: fix the problem instead. CI runs the same checks. If the hooks are missing (for example after cloning without installing), run `pnpm exec lefthook install`.

## 4. Claude Code (strongly recommended)

The repository ships a shared Claude Code setup in [.claude/settings.json](.claude/settings.json): the plugins below are enabled at project scope and their marketplaces are declared in `extraKnownMarketplaces`. When you open the repository in Claude Code and trust the folder, it offers to install them.

If it does not, install them by hand:

```sh
# Third-party marketplaces (the official one is known by default)
claude plugin marketplace add DietrichGebert/ponytail
claude plugin marketplace add brandonsimpson/devils-advocate
claude plugin marketplace add blader/humanizer
claude plugin marketplace add vuejs-ai/skills

# Plugins, at project scope
claude plugin install commit-commands@claude-plugins-official --scope project
claude plugin install context7@claude-plugins-official --scope project
claude plugin install claude-md-management@claude-plugins-official --scope project
claude plugin install frontend-design@claude-plugins-official --scope project
claude plugin install github@claude-plugins-official --scope project
claude plugin install mattpocock-skills@claude-plugins-official --scope project
claude plugin install typescript-lsp@claude-plugins-official --scope project
claude plugin install playwright@claude-plugins-official --scope project
claude plugin install security-guidance@claude-plugins-official --scope project
claude plugin install ponytail@ponytail --scope project
claude plugin install devils-advocate@devils-advocate --scope project
claude plugin install humanizer@humanizer --scope project
claude plugin install vue-skills-bundle@vue-skills --scope project
```

### Plugins

**Use each plugin only when it fits the task.** They are tools, not defaults. For example, `ponytail` pushes for the smallest change: right for small features, bug fixes and refactors, wrong for architecture design, where alternatives must be compared and argued in an ADR.

| Plugin | Use it for |
| --- | --- |
| `commit-commands` | Commit, push and PR shortcuts. In this repo, prefer the project `commit` and `open-pr` skills, which follow our conventions |
| `context7` | Up-to-date library documentation (NestJS, Vue, Drizzle, ...) instead of the model's memory |
| `claude-md-management` | Auditing and updating `CLAUDE.md` |
| `frontend-design` | Visual direction when building web UI |
| `github` | Issues, PRs and reviews through the GitHub API |
| `mattpocock-skills` | TDD, diagnosing bugs, domain modelling, code review, grilling a plan |
| `typescript-lsp` | Type-aware navigation and diagnostics |
| `playwright` | Driving a browser to check the web client or write E2E tests |
| `security-guidance` | Security warnings while editing code |
| `ponytail` | Smallest complete change: small features, fixes, refactors. Not for architecture or ADRs |
| `devils-advocate` | Adversarial critique of a plan or a change before you commit to it |
| `humanizer` | Removing AI tells from prose (docs, ADRs, PR descriptions) |
| `vue-skills-bundle` | Vue 3 best practices, Pinia, Vue Router, testing |

### Project skills

Skills in [.claude/skills/](.claude/skills/) are versioned with the code and load automatically.

| Skill | Triggers on |
| --- | --- |
| `commit` | Any commit: atomic, ordered Conventional Commits, fixups folded into the commit they fix |
| `open-pr` | Opening or updating a PR: template body, title, labels, reviewers, linked issues |
| `grill-me` | Stress-testing a plan or decision through a round of questions |
| `modern-docs-and-adrs` | Writing documentation and ADRs, detecting doc drift |
| `nestjs-architecture-principles` | Module boundaries, layering, ports and adapters |
| `nestjs-professional-software-engineering` | Implementing, refactoring and testing NestJS code |
| `nestjs-oop-design-patterns` | OOP, SOLID and design patterns in NestJS/TypeScript |
| `nestjs-features-performance` | Guards, pipes, errors, security, queues, observability, scaling |
| `nestjs-code-audit` | Read-only quality audit of a NestJS codebase |
| `nestjs-feature-audit` | Checking one feature against its roadmap on a branch |
| `nestjs-git-commit-pr-message` | Changelog and release text (plain commits and PRs go to `commit` and `open-pr`) |

### Optional extras

- **[graphify](https://github.com/Graphify-Labs/graphify)**: builds a knowledge graph of the codebase that Claude can query (`/graphify`). Install with `uv tool install graphifyy && graphify install`. Its output, `graphify-out/`, is git-ignored.
- **[Claude in Chrome](https://code.claude.com/docs/en/chrome)**: lets Claude drive your Chrome to check the web client. Install the extension, then start Claude Code with `claude --chrome`.

## 5. Everyday commands

```sh
pnpm build          # build every package, dependencies first
pnpm lint           # ESLint on every package
pnpm typecheck      # tsc / vue-tsc on every package
pnpm test           # tests of every package (no Docker: *.db.test.ts excluded)
pnpm test:db        # PostgreSQL tests (*.db.test.ts) of every package, needs Docker
pnpm format         # Prettier, write
pnpm format:check   # Prettier, check only (CI)
pnpm web:dev        # run the web client locally (http://localhost:5173)
pnpm docs:dev       # run the documentation site locally
pnpm docs:new-adr   # create a new ADR from the template
pnpm db:generate    # write a SQL migration for each changed Drizzle schema
pnpm db:check       # fail if a schema changed without a committed migration
pnpm new-connector <name>     # create apps/connector-<name>, see Connectors below
pnpm remove-connector <name>  # delete it, its compose include and its env block
pnpm test:scaffold  # slow end-to-end check of the connector template
```

After changing an endpoint or a contract schema, run `pnpm --filter @area/core test -u` and commit `apps/core/openapi.json`; CI fails if it is stale.

To add a table, a migration or a database, follow [packages/db/README.md](packages/db/README.md#add-a-table-and-a-migration).

`build`, `lint`, `typecheck` and `test` run with `pnpm -r`, which orders packages by their workspace dependencies. `format` runs once from the root. Shared configs are workspace packages; each package extends them and defines its own `build`, `lint`, `test` and `typecheck` scripts. Only Prettier stays at the root (`prettier.config.js`).

| Package                | Use it with                                                                                          |
| :--------------------- | :--------------------------------------------------------------------------------------------------- |
| `@area/tsconfig`       | `"extends": "@area/tsconfig/<base\|library\|nest\|web>.json"`; never redefine `strict`            |
| `@area/eslint-config`  | `eslint.config.js`: `export { default } from '@area/eslint-config'` (or `/nest`, `/vue`)             |
| `@area/vitest-config`  | `vitest.config.js`: `nodePreset` from `/node` (SWC, decorator metadata) or `webPreset` from `/web`   |

`core` also adds `@area/eslint-config/core`, which forbids importing another module's repository or schema ([ADR-0006](apps/docs/src/adr/0006-mvp-service-split.md)). The packages under `fixtures/` prove each preset: they typecheck, lint and run a test in CI.

### Contracts

`packages/contracts` (`@area/contracts`) holds what `core`, the connectors and the web client share, written by hand (never derived from Drizzle row types, ADR-0005). Each contract is a **Zod** schema plus its inferred type: Zod runs in the browser and in NestJS, and types cannot drift from validation. Folders: `messages/` (broker payloads), `api/` (request and response DTOs), `catalog/` (`about.json`, connector manifest).

- Add the schema in the matching folder and export it from `src/index.ts`.
- Every broker message has `schemaVersion: z.literal(n)`. Breaking change: add a new schema with `n + 1` and keep the old one until no producer sends it. Additive optional field: no bump.
- Contracts must not import from any database schema.
- Consumers add `"@area/contracts": "workspace:*"`. Types resolve from `src`, so `pnpm typecheck` catches a changed field in every consumer; run `pnpm --filter @area/contracts build` before running a consumer at runtime (`pnpm -r build` does it).

### Connectors

A connector (one per Service) is a service of its own (ADR-0001, ADR-0006), generated from [`apps/connector-template`](apps/connector-template/). Shared logic lives in [`@area/connector-kit`](packages/connector-kit/): `bootstrapConnector` (Nest on Fastify, validated config, its `DbModule`, its broker client and outbox relay, a heartbeat to `core.catalog` every 30 s, `GET /health`, manifest validated at boot then published to `core.catalog`, consumer of its queue `connector.<name>`), `TokenClient`, `@ActionHandler` and `@ReactionHandler` (the code of each node), `@NodeGuard` (a check before every node), `@OptionsFor` (the options of a dynamic `select` parameter, from the user's account) and `migrateConnector`. A connector holds only what is specific to it.

```sh
pnpm new-connector github
```

This command:

1. Checks the name: kebab-case (`a-z`, `0-9`, single dashes). `template`, `kit`, `core` and existing connectors are refused.
2. Copies the template to `apps/connector-github` as `@area/connector-github`, renaming `connector-template`, `connector_template`, `CONNECTOR_TEMPLATE` and its queue `connector.template`.
3. Adds `apps/connector-github/compose.yaml` to the `include:` list of `compose.base.yaml`.
4. Adds the passwords of its database and broker user (`CONNECTOR_GITHUB_DB_OWNER_PASSWORD`, `CONNECTOR_GITHUB_DB_RUNTIME_PASSWORD`, `CONNECTOR_GITHUB_BROKER_PASSWORD`, dev values) to `.env.example`, and to your `.env` if you have one.
5. Runs `pnpm install` to link the new package.

If any step fails, nothing is left behind: the new folder, `compose.base.yaml`, `.env.example`, `.env` and `pnpm-lock.yaml` are restored. The generated connector builds, tests and boots with no edit. The pool and the broker client connect in the background, so it starts without PostgreSQL or RabbitMQ; `/health` then answers `503 {"status":"degraded"}` until the broker is reachable:

```sh
pnpm --filter "@area/connector-github..." build
pnpm --filter @area/connector-github test
CONNECTOR_GITHUB_DATABASE_URL=postgres://connector_github_runtime:dev-connector-github-runtime@localhost:5432/connector_github \
CONNECTOR_GITHUB_BROKER_URL=amqp://connector-github:dev-connector-github-broker@localhost:5672/area \
  pnpm --filter @area/connector-github start    # GET http://localhost:3000/health
```

In Compose, its `compose.yaml` runs four services; the app waits for the others:

| Service                          | What it does                                                                                       |
| -------------------------------- | -------------------------------------------------------------------------------------------------- |
| `connector-github-db-bootstrap`  | Creates `connector_github` and its `_owner` and `_runtime` roles with `infra/postgres/bootstrap.sh`, then exits. |
| `connector-github-broker-bootstrap` | Creates its broker user `connector-github` and its queue `connector.github`, with retry queues and a dead-letter queue, with `infra/rabbitmq/bootstrap.sh` ([ADR-0008](apps/docs/src/adr/0008-message-broker.md)), then exits. |
| `connector-github-migrate`       | Applies its committed migrations with the owner role (`node dist/migrate.js`), then exits.         |
| `connector-github`               | The app, with the runtime role only.                                                               |

Then edit, in the new folder only:

| File                 | What to do                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------- |
| `src/manifest.ts`    | Describe the Service and declare its Actions and REActions, with their parameters and outputs (typed `ConnectorManifest`, validated at boot, see the [about.json reference](apps/docs/src/reference/about-json.md)). |
| `src/env.ts`         | Add the connector's variables to `connectorBaseEnv` with `.extend()`.                       |
| `src/db/schema.ts`   | Declare its tables, then `pnpm db:generate -- --name <change>` ([packages/db](packages/db/README.md#add-a-table-and-a-migration)). Inject the database with `@InjectDb(db.name)`. |
| `src/connector.ts`   | Add other Nest modules to `imports`, if it needs any.                                       |
| `src/nodes.module.ts` | List the providers that hold its `@ActionHandler` and `@ReactionHandler` functions (see below). |
| `README.md`          | List the variables you added.                                                               |
| `examples/`          | Sketches of an Action and a REAction. Delete them once yours are written.                   |

Commit the new folder, `compose.base.yaml`, `.env.example` and `pnpm-lock.yaml` together. Not covered yet: storing the published manifest in the catalogue (#29).

#### Messages

A connector talks to core through RabbitMQ only ([ADR-0008](apps/docs/src/adr/0008-message-broker.md), [`@area/messaging`](packages/messaging/README.md)); every message is a versioned envelope checked against its schema in `@area/contracts`, on send and on receipt.

- **Receive**: nothing to write, the kit consumes `connector.<name>`. Put `@ActionHandler('<service>.<action>')` on a poll function ([ADR-0025](apps/docs/src/adr/0025-hooks-polling-and-event-identification.md)) and `@ReactionHandler('<service>.<reaction>')` on the function that runs a REAction, in a provider of `src/nodes.module.ts`. Every node of the manifest needs exactly one: the connector refuses to start otherwise, and names the ones missing.
- **Answer**: a poll function returns its new events and the next cursor; the kit sends each event once. A REAction returns the node's data or throws, a `ReactionError` or an HTTP error with a `status`; the kit reports one `job.result.v1` either way, and the engine retries a retryable failure up to `BROKER_RETRY_DELAYS_MS` times, then dead-letters it ([ADR-0024](apps/docs/src/adr/0024-run-model.md)).
- **Guard**: `@NodeGuard()` marks a check that runs before every poll and every REAction, and throws to refuse one. Discord uses it to keep users out of servers they do not manage.
- **Send**: the kit already sends `event.detected.v1` and `job.result.v1`. Any other message that follows a database change is written with `enqueue(tx, queue, message)` in the same transaction as the change, and wrap the processing in `handleOnce(tx, message, ...)` so a redelivered job runs once. The kit runs the outbox relay; the outbox and inbox tables come from the line in `src/db/schema.ts`, keep it.
- **Tokens**: `TokenClient.forUser(userId)` asks `core.credentials` for an access token when the connector acts. Use it for the call and drop it: never store it nor put it in a message.

`pnpm remove-connector github` deletes `apps/connector-github`, its `include:` line, its block in `.env.example` and `.env`, then runs `pnpm install`. The rest of the workspace still builds. Its database is left in PostgreSQL and its broker user and queues in RabbitMQ, never dropped.

To change the template, edit [`apps/connector-template`](apps/connector-template/) like any app: it builds, lints and tests with the workspace, but it is never deployed. Logic every connector shares goes in `connector-kit` instead, so existing connectors get it too. Then run `pnpm test:scaffold`, which checks, in order:

1. Invalid names are refused and nothing is written.
2. `demo` is scaffolded with no template name left, its passwords are in `.env.example` and `docker compose config` accepts it (when Docker is installed).
3. `demo` builds, lints, typechecks and tests.
4. `demo` boots and `GET /health` returns `503 degraded` without a broker; its migrate entrypoint refuses to run without its owner URL.
5. `demo` is removed, and `compose.base.yaml` and `.env.example` are back to what they were.
6. The workspace still builds and typechecks.

The CI pipeline runs this command (#63).

## 6. Workflow

1. **Issue**: every change starts from an issue on the board. See [Issues and board](apps/docs/src/project-management/issues.md).
2. **Branch**: `<type>/<scope>/<topic>`, for example `feat/web/workflow-builder`. See [Branches](apps/docs/src/project-management/pull-requests.md#branches).
3. **Commits**: Conventional Commits, atomic and ordered. See [Commits](apps/docs/src/project-management/commits.md).

   ```text
   feat(api): serve openapi spec and ui from core
   fix(workspace): match .ts imports in the module boundary rule
   docs(adr): add ADR-0016 openapi generation from zod contracts
   docs(readme): document the core databases and migrations
   ```

4. **Pull request**: fill the template, link the issue, request review. See [Pull requests](apps/docs/src/project-management/pull-requests.md).
5. **Done**: the issue meets the [Definition of done](apps/docs/src/project-management/issues.md#definition-of-done).

Protection rules on `main` are described in [Repository rules](apps/docs/src/project-management/repository-rules.md).

### Imports in `core`

Modules import each other through the alias, never with `../` ([ADR-0019](apps/docs/src/adr/0019-core-module-imports-use-a-package-json-imports-alias.md)):

```ts
import { OrdersService } from '#modules/orders/orders.service.ts'; // other module
import { helper } from './helper.ts'; // same directory or below
```

A module never imports another module's `*.repository` or `*.schema`: call its service. `pnpm lint` enforces both.

## 7. Before you push

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

The hooks cover formatting, lint and typecheck on what you touch; tests and build are on you. CI runs commitlint on every PR and builds the docs site when it changes.

## 8. Documentation and ADRs

- Run the docs site locally with `pnpm docs:dev`.
- A technical choice that others will have to live with (a framework, a store, a protocol, a boundary) gets an ADR: `pnpm docs:new-adr`. Compare real alternatives and state the consequences. Existing ADRs are in [apps/docs/src/adr/](apps/docs/src/adr/).
- Update `README.md`, this file or an ADR in the same PR as the change that makes them stale.

## 9. Getting help

Blocked for more than about 30 minutes? Ask in the team Discord chat. The chat is for speed, GitHub is for memory: anything decided there goes into the issue, the PR or the docs. See [Rituals](apps/docs/src/project-management/rituals.md).
