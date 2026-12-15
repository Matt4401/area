# Continuous integration

> **In short:** every pull request and every push to `main` runs [`ci.yml`](https://github.com/Matt4401/area/blob/main/.github/workflows/ci.yml). One gate job, `ci`, sums up the others, and it is the check that blocks the merge (see [repository rules](repository-rules#_4-required-status-checks)).

## Jobs

| Job | Runs | Locally |
| :-- | :-- | :-- |
| `format` | Prettier on the whole repository | `pnpm format:check` |
| `lint` | ESLint in every workspace package | `pnpm -r --no-bail lint` |
| `typecheck` | `tsc` / `vue-tsc` in every package, after building `packages/*` | `pnpm --filter "./packages/**" build && pnpm -r --no-bail typecheck` |
| `test` | Vitest in every package, after building `packages/*`. No Docker: `*.db.test.ts` files are excluded | `pnpm --filter "./packages/**" build && pnpm -r --no-bail test` |
| `migrations` | `drizzle-kit check` and `generate` for every folder holding a `drizzle.config.ts`, after building `packages/*`; fails, naming the owner, when a schema changed without its committed migration. No database | `pnpm --filter "./packages/**" build && pnpm db:check` |
| `test-db` | `*.db.test.ts` in every package with a `test:db` script: real PostgreSQL (Testcontainers, Docker), committed migrations applied, after building `packages/*` | `pnpm --filter "./packages/**" build && pnpm -r --no-bail --if-present test:db` |
| `e2e` | Acceptance scenarios of the workflow engine (`apps/e2e`): core's engine and two connectors against a real PostgreSQL and RabbitMQ (Testcontainers). Not part of `test`, so the Docker-heavy run stays apart | `pnpm --filter "./packages/**" build && pnpm --filter @area/e2e test:e2e` |
| `build` | Build of every package and app, docs included (dead links fail it) | `pnpm build` |
| `smoke` | Builds and starts the Docker Compose stack from `.env.example`, then checks routing, headers, isolation and `GET /api/ping` through Traefik. On failure, prints `docker compose ps` and the logs | `cp .env.example .env && pnpm compose:smoke` |
| `android` | Android Lint, unit tests and debug APK of `apps/mobile` (outside the pnpm workspace, so no Node); uploads `app-debug.apk` as the `app-debug` artifact | `cd apps/mobile && ./gradlew lint testDebugUnitTest assembleDebug` |
| `ci` | Gate: fails if any job above failed or was cancelled | none |
| `Conventional Commits` | Commit messages of the PR ([`commitlint.yml`](https://github.com/Matt4401/area/blob/main/.github/workflows/commitlint.yml), see [commits](commits)) | `pnpm exec commitlint --from origin/main` |

Every job sets up the workspace the same way, with the [`.github/actions/setup`](https://github.com/Matt4401/area/blob/main/.github/actions/setup/action.yml) composite action: checkout, pnpm from `package.json`, Node from `.nvmrc`, cached pnpm store, `pnpm install --frozen-lockfile`. Jobs reference it as `$/.github/actions/setup`. The [`$/` prefix](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#example-using-an-action-in-the-same-repository-as-the-workflow-at-the-running-commit-recommended) loads the action from the running commit without a prior checkout, so a pull request always runs its own version of the action. Pass `fetch-depth: 0` when the job needs the full history (commitlint does). `actionlint` 1.7.12 does not know `$/` yet and reports it as an invalid format.

`typecheck`, `test` and `test-db` build `packages/*` first because some packages are resolved through their `dist/` folder (`@area/config`, the runtime entry of `@area/contracts`), and a fresh checkout has none.

`--no-bail` lists every failing package instead of stopping at the first one.

`migrations` and `test-db` need no change for a new database: `db:check` finds every `drizzle.config.ts`, and `test:db` runs in every package that declares it (`--if-present`). A connector created with `pnpm new-connector` inherits both from the template.

## The gate

The ruleset requires only `ci` and `Conventional Commits`, not each job. So adding a job never needs an admin to edit the ruleset.

- A job that **failed** or was **cancelled** turns `ci` red.
- A job that was **skipped** (for example by an `if:` condition) counts as passed.

## Adding a job

1. Add the job to `ci.yml`, starting with `- uses: $/.github/actions/setup`. A job that needs no Node starts with `actions/checkout` instead.
2. Add its name to the `needs:` list of the `ci` job. A job missing from that list is not blocking.
3. Add a row to the table above, with the command that reproduces it locally.
