# Contributing to AREA

This guide gets you from a fresh clone to a merged pull request. Team rules (commits, branches, PRs, board) live on the documentation site under [Project management](apps/docs/src/project-management/index.md); this page links to them rather than repeating them.

> The guide for adding a Service, an Action, a REAction or a workflow node is not written yet; it will be a section of this file.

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
pnpm test           # tests of every package
pnpm format         # Prettier, write
pnpm format:check   # Prettier, check only (CI)
pnpm web:dev        # run the web client locally (http://localhost:5173)
pnpm docs:dev       # run the documentation site locally
pnpm docs:new-adr   # create a new ADR from the template
pnpm db:generate    # write a SQL migration for each changed Drizzle schema
pnpm db:check       # fail if a schema changed without a committed migration
```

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
