# CLAUDE.md

Context for AI agents working on this repository. Requirements and decisions live in the docs site (`apps/docs`, VitePress); this file only points to them.

## The project in one paragraph

AREA is an automation platform inspired by IFTTT and Zapier. Users subscribe to third-party **Services**, then build **workflows** where an **Action** (an event detected in a service) triggers one or more **REActions** (tasks performed in a service). The product is made of an **application server**, a **web client** and an **Android mobile client**. The team acts as software architects: understand the need, compare alternatives, integrate existing components, prove choices with PoCs, and defend the trade-offs. Code we write is mostly business logic and glue.

> Interconnecting two APIs is not the hard part. Assembling many parts into one product that runs on its own, survives its own failures, and can be handed to someone else is.

## Where things live

- **Subject (verbatim)**: `apps/docs/subject/` (`area-project.pdf`, `area-additional_features.pdf`, `area-security_evidence.pdf`). The pages below summarise it; read the PDF only for exact wording or unclear points.
- **Stack decisions**: ADRs in [apps/docs/src/adr/](apps/docs/src/adr/), the source of truth. Do not assume a stack that is not in the code or an ADR; anything not covered by an ADR (e.g. the workflow engine) is still open. New ADRs: `apps/docs/templates/adr.md` via `apps/docs/scripts/new-adr.mjs`.
- **Requirements** (common base: auth, workflows, data between nodes, hooks, clients, API, build): [apps/docs/src/requirements.md](apps/docs/src/requirements.md). Read it before touching workflow, auth, hook, client or API code.
- **MVP scope**: [apps/docs/src/mvp.md](apps/docs/src/mvp.md).
- **Milestones, quantities (S, A+R, D), documentation deliverables**: [apps/docs/src/project-management/milestones.md](apps/docs/src/project-management/milestones.md).
- **Additional features catalogue**: skill `area-feature-catalogue`. **Security evidence notes**: skill `area-security-evidence`.
- The repo is a **pnpm workspace** (Node version in `.nvmrc`).

## Workflow

**Core skills** (win over any overlapping skill): `commit`, `open-pr`, `issue`, `fix-conflicts`, and `grill-me` for questions. Order of use: `grill-me`, then the domain skills (NestJS, Vue, `prototype`) while building, then `commit`, then `open-pr`; `issue` for tracking. `fix-conflicts` is called automatically, at any point, as soon as a conflict appears.

- **Worktree**: before starting a new task, if work is in progress (uncommitted changes, a non-main branch, another worktree or an open PR, unpushed commits), ask with `AskUserQuestion`: new worktree off `main` (recommended), continue in the current tree, or switch to an existing worktree. Once per task, not per message.
- **Worktree cleanup**: only for worktrees you created (under `.claude/worktrees/`). Ask whether to delete it when you create it and again when its PR is opened. At the start of a session, remove those whose PR is merged or closed (`commit-commands:clean_gone`).
- **grill-me**: required for new features, architecture decisions and ADRs, changes to workflow or tooling (CLAUDE.md, skills, CI), and requests that would make you guess a decision that is the user's. Skipped when the user says "just do it", for typos, and for straightforward bug fixes.
- **Conflicts**: invoke `fix-conflicts` without being asked whenever a rebase, merge, cherry-pick or stash pop hits a conflict, a branch is behind its base before a push or PR, or a PR is conflicting. Always rebase, never merge the base into a branch. Force push is authorized (`--force-with-lease`, own branches only, never `main`). It auto-fixes high-confidence hunks, asks with `AskUserQuestion` for the rest, works a `gh stack` stack from the bottom up one branch at a time (fix, verify, push, then the next), and ends with a summary. A `PostToolUse` hook (`.claude/hooks/conflict-reminder.sh`) reminds you when git output shows a conflict.
- **Frontend mock**: a new screen or flow on web or mobile starts with a UI mock (`prototype` skill). The user approves it with `AskUserQuestion` before any real code. Commit it next to the feature (`apps/web/mocks/<feature>/`, `apps/mobile/mocks/<feature>/`), keep it out of the build and lint, and delete it when the real screen ships. Tweaks to an existing screen need no mock.
