# Commits

`main` is rebase-merged without squash (see [pull requests](./pull-requests#merging)), so every commit of a branch lands on `main` as written. Commits are part of the deliverable: a reviewer, a teammate running `git bisect`, or a juror at the defense should be able to read the history top to bottom.

## Format

[Conventional Commits](https://www.conventionalcommits.org/):

```text
<type>(<scope>)[!]: <subject>

<body: why, wrapped at 72>

<footers>
```

| Part | Rule |
| --- | --- |
| type | `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `style`, `revert`. A docs-only change is `docs`. |
| scope | One of the `scopes` listed in [`commitlint.config.js`](https://github.com/Matt4401/area/blob/main/commitlint.config.js). If none fits, add one there in the same commit that first uses it. |
| subject | Imperative, lowercase start, no final period, header at most 72 characters. Says what the commit does: `add retry policy to discord connector`, not `update files`. |
| body | Optional. Write it when the reason is not obvious from the subject: why, the alternative rejected, a consequence the reviewer should know. |
| footers | `Refs #N` for a related issue (`Closes #N` goes in the PR body). `BREAKING CHANGE: ...` plus `!` in the header when a contract breaks: OpenAPI or `about.json` shape, DB schema, required env vars, removed endpoint or node type. |

```text
feat(web): add workflow builder canvas
docs(adr): add ADR-0007 Android client technology
fix(github-connector): deduplicate push events by delivery id

GitHub redelivers webhooks after a timeout, which started the same
workflow twice. The delivery id is now stored and checked first.

Refs #42
```

## Atomic and ordered

- **One logical change per commit.** A feature with its tests, a refactor, a dependency bump, a doc page. Each commit builds and lints on its own, and reverting it undoes exactly one thing.
- **Split what is reviewed separately**: a refactor and the behaviour change it enables, formatting and logic, a new dependency and the code that uses it. Generated files (lockfile, migration) go with the change that produced them.
- **Order by dependency**: config and dependencies, then shared code, then the implementation with its tests, then wiring, then docs. Nothing refers to something a later commit introduces.

## Small fixes go into the commit they fix

A typo, a forgotten file or a review follow-up on a commit that is not on `main` yet is folded into that commit instead of piling up `fix typo` commits:

```bash
git commit --fixup=<sha>                      # records the fix against <sha>
git rebase -i --autosquash origin/main        # folds it in
git push --force-with-lease                   # only if the branch was already pushed
```

Rewriting your own feature branch is fine; `--force-with-lease` refuses to overwrite commits you have not seen. `main` is never rewritten. CI rejects a PR that still contains `fixup!` or `squash!` commits.

## Enforcement

| Where | What runs | Defined in |
| --- | --- | --- |
| `git commit` | `commit-msg`: commitlint on the message | `lefthook.yml`, `commitlint.config.js` |
| `git commit` | `pre-commit`: Prettier check and ESLint on staged files | `lefthook.yml` |
| `git push` | `pre-push`: `pnpm typecheck` | `lefthook.yml` |
| Every PR | commitlint on all PR commits, no leftover `fixup!` commits | `.github/workflows/commitlint.yml` |

The hooks are installed by `pnpm install` (root `prepare` script runs `lefthook install`). If a hook fails, fix what it reports and commit again. `--no-verify` only moves the failure to CI.

Check a message by hand:

```bash
echo "feat(web): add login page" | pnpm exec commitlint
```

## With an agent

The `commit` agent skill in `.claude/skills/commit` applies this page: it splits the working tree into atomic commits, orders them, writes the messages, proposes folding small fixes into earlier commits, and branches off `main` first when needed. The `open-pr` skill commits through it. Doing it by hand gives the same result.
