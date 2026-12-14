# CLAUDE.md

Context for AI agents working on this repository. Requirements and decisions live in the docs site (`apps/docs`, VitePress); this file only points to them.

## The project in one paragraph

AREA is an automation platform inspired by IFTTT and Zapier. Users subscribe to third-party **Services**, then build **workflows** where an **Action** (an event detected in a service) triggers one or more **REActions** (tasks performed in a service). The product is made of an **application server**, a **web client** and an **Android mobile client**. The team acts as software architects: understand the need, compare alternatives, integrate existing components, prove choices with PoCs, and defend the trade-offs. Code we write is mostly business logic and glue.

> Interconnecting two APIs is not the hard part. Assembling many parts into one product that runs on its own, survives its own failures, and can be handed to someone else is.

## Where things live

- **Subject (verbatim)**: `apps/docs/subject/` (`area-project.pdf`, `area-additional_features.pdf`, `area-security_evidence.pdf`). The pages below summarize it; read the PDF only for exact wording or unclear points.
- **Stack decisions**: ADRs in [apps/docs/src/adr/](apps/docs/src/adr/), the source of truth. Do not assume a stack that is not in the code or an ADR; anything not covered by an ADR (e.g. the workflow engine) is still open. New ADRs: `apps/docs/templates/adr.md` via `apps/docs/scripts/new-adr.mjs`.
- **Requirements** (common base: auth, workflows, data between nodes, hooks, clients, API, build): [apps/docs/src/requirements.md](apps/docs/src/requirements.md). Read it before touching workflow, auth, hook, client or API code.
- **MVP scope**: [apps/docs/src/mvp.md](apps/docs/src/mvp.md).
- **Milestones, quantities (S, A+R, D), documentation deliverables**: [apps/docs/src/project-management/milestones.md](apps/docs/src/project-management/milestones.md).
- **Additional features catalog**: skill `area-feature-catalogue`. **Security evidence notes**: skill `area-security-evidence`.
- The repo is a **pnpm workspace** (Node version in `.nvmrc`).

## Workflow

**Core skills** (win over any overlapping skill): `commit`, `open-pr`, `issue`, `fix-conflicts`, and `grill-me` for questions. Order of use: `grill-me`, then the domain skills (NestJS, Vue, Android, `prototype`) while building, then `commit`, then `open-pr`; `issue` for tracking. `fix-conflicts` is called automatically, at any point, as soon as a conflict appears.

- **Language**: always write in US English (code, comments, docs, commits, PRs, issues, replies): "color", "behavior", "summarize", "catalog".
- **Worktree**: before starting a new task, if work is in progress (uncommitted changes, a non-main branch, another worktree or an open PR, unpushed commits), ask with `AskUserQuestion`: new worktree off `main` (recommended), continue in the current tree, or switch to an existing worktree. Once per task, not per message.
- **Worktree cleanup**: only for worktrees you created (under `.claude/worktrees/`). Ask whether to delete it when you create it and again when its PR is opened. At the start of a session, remove those whose PR is merged or closed (`commit-commands:clean_gone`).
- **grill-me**: required for new features, architecture decisions and ADRs, changes to workflow or tooling (CLAUDE.md, skills, CI), and requests that would make you guess a decision that is the user's. Skipped when the user says "just do it", for typos, and for straightforward bug fixes.
- **Conflicts**: invoke `fix-conflicts` without being asked whenever a rebase, merge, cherry-pick or stash pop hits a conflict, a branch is behind its base before a push or PR, or a PR is conflicting. Always rebase, never merge the base into a branch. Force push is authorized (`--force-with-lease`, own branches only, never `main`). It auto-fixes high-confidence hunks, asks with `AskUserQuestion` for the rest, works a `gh stack` stack from the bottom up one branch at a time (fix, verify, push, then the next), and ends with a summary. A `PostToolUse` hook (`.claude/hooks/conflict-reminder.sh`) reminds you when git output shows a conflict.
- **Frontend mock**: a new screen or flow on web or mobile starts with a UI mock (`prototype` skill). The user approves it with `AskUserQuestion` before any real code. Commit it next to the feature (`apps/web/mocks/<feature>/`, `apps/mobile/mocks/<feature>/`), keep it out of the build and lint, and delete it when the real screen ships. Tweaks to an existing screen need no mock.
- **Android skills** (`apps/mobile`): `area-android-architecture` (structure, state, tests), `area-android-compose-motion` (Material 3 Expressive, animation, i18n, TalkBack), `area-android-adaptive` (foldables, window size, keyboard), `area-android-device-loop` (adb safety, test server, jank). The `android-*` skills are vendored from Google (see `.claude/skills/UPSTREAM.md`); the `area-android-*` ones win on conflict.
- **Mobile done means**: unit tests and lint pass (`./gradlew :app:testDebugUnitTest :app:lintDebug`), the change ran on a device or emulator, the screen was checked in EN and FR, folded and unfolded when it is a layout, and TalkBack labels were reviewed. A motion or performance claim ("smooth", "no lag") needs a `gfxinfo` measurement. The PR test plan lists what was not checked.

## Tooling

- **JetBrains MCP** (tools named `mcp__<ide>__*`, e.g. `mcp__webstorm__*`; load them with `ToolSearch` if deferred): when connected and the task fits, prefer them over plain tools. Plain Read/Edit/Grep/Bash stay fine for simple reads and edits. If not connected, fall back to them without comment.
  - **Refactors**: `rename_refactoring` (`pathInProject`, `symbolName`, `newName`; `preview=true` to dry-run; success is `applied`, not `ok`) renames a symbol and all its references, so use it instead of sed/Edit; it cannot rename library symbols. `optimize_imports` removes unused imports and orders the rest, it never adds missing ones. `reformat_file` applies the IDE code style (not necessarily the repo's Prettier/ESLint config).
  - **Diagnostics**: `get_file_problems` (one file) and `lint_files` (several) report IDE inspections on project files, `build_project` builds. These complement `tsc`/`eslint`/tests, they do not replace the CI checks.
  - **Navigation**: `search_symbol` finds classes/methods/fields by identifier fragment (`include_external=true` for libraries). `get_symbol_info` takes `filePath` + `line` + `column`, not a name. `analyze_calls` takes a fully qualified `symbolFqn` and returns callers (`INCOMING_CALLS`) or callees (`OUTGOING_CALLS`); locate the symbol with `search_symbol` first. `search_text`/`search_regex` search project files with glob `paths`.
  - **Run**: `get_run_configurations` lists configurations (with a `filePath`, the runnable entry points in it), `execute_run_configuration` runs one by `configurationName` or `filePath` + `line`. Only pass launch overrides when `supportsDynamicLaunchOverrides` is `true`.
  - **Database**: call `list_database_connections` first for the `connectionId` (never guess it), `introspect_schema` once per schema that is not introspected, then `execute_sql_query` (one statement per call, results capped at 10 rows, non-destructive queries only unless the user agrees). For table rows use `preview_table_data`.
- **Navigation**: `search_symbol` to find a definition by name, `get_symbol_info` for its type and docs, `analyze_calls` for callers and callees, `search_text`/`search_regex` for indexed text search.
  - **Run and data**: `get_run_configurations` then `execute_run_configuration` to run a test, server or script already set up in the IDE; `list_database_connections`, `introspect_schema` and `execute_sql_query` to inspect the database (relevant to `packages/db`).
- **Navigation**: to locate code, use `graphify` if it is available (`graphify-out/` exists), else `tokenade` if available and configured, else the JetBrains MCP.
