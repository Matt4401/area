---
name: commit
description: Commits changes in this repo as atomic, ordered Conventional Commits, folding small fixes into the commit they fix. Use for anything about commits, including "commit this", "save my work", checkpointing, splitting, reordering, rewording or squashing commits, amending or fixup, cleaning up branch history, and every commit made on behalf of another skill (open-pr). Takes precedence over any other commit skill.
---

# Commit

Turn the working tree into a history a reviewer reads top to bottom: each commit is **atomic** (one logical change, reverts cleanly), **ordered** (dependencies first), and **described** (Conventional Commits, the why when it is not obvious). `main` is rebase-merged without squash, so these commits land on `main` exactly as written.

Human-facing version of the convention: `apps/docs/src/project-management/commits.md`. Rules enforced by tools: `commitlint.config.js` (message, scope list) and `lefthook.yml` (hooks).

## 1. Survey

Run in parallel: `git status`, `git diff`, `git diff --cached`, `git branch --show-current`, `git rev-parse --abbrev-ref @{upstream}` (may fail), `git log --oneline origin/main..HEAD`, `git log --oneline -15`.

- **Nothing to commit and no history request**: say so and stop.
- **Pre-staged changes**: the user's staging is a signal of intent; keep it as one group unless it clearly mixes concerns.
- **Exclude** from every commit: likely secrets (`.env*` except `.env.example`, keys, tokens, `credentials*`, `.claude/settings.local.json`), build output, editor files, and changes unrelated to the task at hand when another session or person is working in the tree. List what you left out in the report.

Done when every changed path is classified as: in a group, or excluded with a reason.

## 2. Branch off `main`

On `main` with changes to commit: `git switch -c <type>/<scope>/<topic>` (same type and scope as the first commit, kebab-case topic, suffix if the name exists locally or on `origin`). Uncommitted changes follow. If local `main` was ahead of `origin/main`, the commits now live on the branch: run `git branch -f main origin/main`. `main` ends identical to `origin/main`. Say so in the report.

## 3. Fold or add

For each group, decide whether it is a **new change** or a **touch-up** of a commit already on the branch (`origin/main..HEAD`): a typo, a forgotten file, a lint fix, a review follow-up, a small `fix` to code that one of those commits introduced and that is not on `main` yet. Find the target with `git log origin/main..HEAD -- <paths>` and `git blame` on the touched lines.

A touch-up is **proposed as a fold** with `AskUserQuestion`: "Fold into `<sha> <subject>` (Recommended)" vs "Separate commit". Batch all fold questions into one call. When the target is already pushed, say in the option's description that it rewrites the pushed branch and needs `--force-with-lease`. Targets on `main` are never folded: their fix is a new `fix` commit.

Fold mechanics, and proposals to reword or reorder existing unpushed commits: [history.md](history.md).

## 4. Plan the commits

Group into **atomic** commits, automatically:

- One logical change per commit: a feature with its tests, a refactor, a dependency bump, a doc page. A commit builds and lints on its own.
- Separate what reviewers judge separately: refactor vs behaviour change, formatting vs logic, dependency/config vs code that uses it, a generated file (lockfile, migration) goes with the change that produced it.
- A file mixing concerns is split by hunk (step 5).

**Order** by dependency, so every commit stands on the ones before it: deps and config → shared types and libraries → implementation (with its tests) → wiring and call sites → docs and ADRs. Ties: the order a reviewer needs to understand the change.

Ask with `AskUserQuestion` only when the grouping is genuinely ambiguous (two equally defensible cuts with different review consequences); show the candidate plans in `preview`. Otherwise proceed.

## 5. Stage each commit

Stage exactly one group at a time: `git add -- <paths>` for whole files. For a hunk-level split, write the wanted hunks as a patch to the scratchpad (from `git diff -- <file>`, keep hunk headers intact or regenerate with `git diff -U0` when needed) and `git apply --cached <patch>`. Check with `git diff --cached --stat` and `git diff --cached` that the index holds the group and nothing else.

A rebase, cherry-pick or stash pop that stops on a conflict is handed to the `fix-conflicts` skill. Interactive flags (`git add -p`, `git rebase -i`) are unavailable: use patches and the non-interactive recipes in [history.md](history.md).

## 6. Write the message

```text
<type>(<scope>)[!]: <subject>

<body: why, wrapped at 72>

<footers>
```

- **type**: `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `style`, `revert`. Docs-only changes are `docs`, even for a new doc.
- **scope**: one of the `scopes` exported by `commitlint.config.js`. When none fits, add one to that list (with a short comment) in the same commit that first uses it, and mention it in the report. Omit the scope only for a truly repo-wide change.
- **subject**: imperative, lowercase start, no final period, header ≤ 72 characters. Says what the commit does to the codebase, specifically: `add retry policy to discord connector`, not `update files`.
- **body**: when the why is not obvious from the subject: the reason, the alternative rejected, a consequence a reviewer should know. Trivial commits (typo, formatting, bump) stay one line.
- **footers**:
  - `Refs #N` when the branch name, the user or the linked issue names issue `N`. `Closes` belongs in the PR body, not commits.
  - `!` after the scope plus `BREAKING CHANGE: <what breaks and how to migrate>` when the commit breaks a contract: OpenAPI or `about.json` shape, DB schema without a compatible migration, required env var added or renamed, public package API, removed endpoint or node type.
- Attribution: write only the message itself; this repo's `.claude/settings.json` sets attribution to empty, so add no `Co-Authored-By` or "Generated with" lines.

Pass the message with a heredoc: `git commit -F- <<'EOF' ... EOF`.

## 7. Hooks

`git commit` runs the lefthook hooks: `commit-msg` (commitlint) and `pre-commit` (prettier check and eslint on the staged files). `git push` runs `pre-push` (typecheck).

When a hook fails: read its output, fix the cause (reformat with `pnpm exec prettier --write <files>`, fix lint, reword), re-stage, and run a fresh `git commit`. The failed commit never happened, so `--amend` would touch the previous commit. Hooks always run: fix what they report.

The pre-commit hook checks the working-tree version of staged files. With a hunk-level split that version contains the other hunks too; if a failure comes from a hunk outside the group, fix that hunk in the working tree and keep it in its own group.

If hooks are missing (`ls .git/hooks/commit-msg` fails), run `pnpm install` once (its `prepare` script installs them).

## 8. Push

Push only when the branch already has an upstream **with the same name on `origin`** (`@{upstream}` is `origin/<current branch>`): `git push`, or `git push --force-with-lease` after an approved rewrite of pushed commits. An upstream pointing elsewhere (often `origin/main` after `git switch -c x origin/main`) means: do not push, `git branch --unset-upstream`, mention it. No upstream: leave pushing to the user or to `open-pr`. Push to `main` never happens. Pushing is skipped when the user asked to commit only.

## 9. Report

List the commits created or rewritten (`git log --oneline origin/main..HEAD`), what was folded where, files left out and why, new scopes, push result, and whether you branched off `main`.
