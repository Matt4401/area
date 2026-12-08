# Repository rules

> **In short:** nobody pushes to `main` directly. Every change goes through a pull request approved by at least one other member. `main` cannot be deleted or rewritten.

This page describes how the GitHub repository [`Matt4401/area`](https://github.com/Matt4401/area) protects `main`, and why each setting was chosen.

## Where the rules live

The rules come from a **repository ruleset**, not from the legacy "branch protection" settings.

| Setting         | Value                                                         |
| :-------------- | :------------------------------------------------------------ |
| Ruleset name    | `Main Rules 23-11`                                            |
| Created         | 2026-11-23                                                    |
| Enforcement     | **Active**                                                    |
| Target          | the default branch (`~DEFAULT_BRANCH`, currently `main`)      |
| Bypass list     | **empty**: nobody, admins included, can bypass the rules      |

**Why a ruleset:** it lists every rule in one place, it can be read through the API (`gh api repos/Matt4401/area/rulesets`), and it follows the default branch if `main` is ever renamed.

**Why no bypass:** the rules have to apply to everyone, repository owner included. A rule that the person with the most rights can skip protects nothing.

## Rules on `main`

### 1. Deletion is blocked

`main` cannot be deleted.

**Why:** `main` is the reference for deployments and for the defense. Losing it by mistake (for example with `git push origin :main`) would break the history the team relies on.

### 2. Force-push is blocked

History on `main` cannot be rewritten (`non_fast_forward`).

**Why:** a force-push can silently delete commits that are already merged and reviewed. Everyone's local branches start from `main`, so its history must only move forward.

### 3. A pull request is required

Every change reaches `main` through a pull request.

| Parameter                                  | Value                       | Why                                                                                                           |
| :----------------------------------------- | :-------------------------- | :------------------------------------------------------------------------------------------------------------ |
| Required approvals                         | **1**                       | At least one other member reads every change. With 4 members, 1 approval keeps the flow quick. |
| Extra approval for unattributed changes    | **on**                      | If commits that cannot be attributed are pushed to the PR, one more approval is required. |
| Dismiss stale approvals on push            | off                         | Small fixes after a review do not force a new review. Reviewers rely on trust for later pushes. |
| Require approval of the last push          | off                         | Same reason: keeps small follow-up commits cheap. |
| Code owner review                          | off                         | There is no `CODEOWNERS` file yet. Ownership is shared while the stack is being chosen. |
| Conversation resolution required           | off                         | Comments can stay open as notes without blocking the merge. |
| Allowed merge methods                      | **rebase only** (target)    | Linear history: every commit on `main` is a commit someone wrote and reviewed. No merge commits, no squash. |

**Why:** the subject expects every member to be able to explain the whole product, and it grades architecture choices that the team defends together. Review is how knowledge spreads and how decisions (ADRs, code) are checked before they become the reference.

### 4. Required status checks

The `required_status_checks` rule lists two checks. A pull request cannot be merged until both are green:

| Check | Workflow | Covers |
| :-- | :-- | :-- |
| `ci` | `ci.yml` | Gate over format, lint, typecheck, tests and build of every package ([continuous integration](ci)) |
| `Conventional Commits` | `commitlint.yml` | Commit messages of the PR ([commits](commits)) |

**Why only a gate:** `ci` fails when any job of `ci.yml` fails, so new jobs (Android, database checks, Compose smoke test) are added to the workflow without editing the ruleset, which only an admin can do.

## Repository settings

| Setting                         | Value   | Why                                                                     |
| :------------------------------ | :------ | :---------------------------------------------------------------------- |
| Delete branch on merge          | **on**  | Merged branches disappear on their own, so the branch list stays short. |
| Auto-merge                      | off     | A PR is merged by a person who checks it is ready.                      |
| Merge commit / squash / rebase  | rebase only (target) | Matches the methods allowed by the ruleset.                |

## Workflow for a contributor

```bash
git switch main && git pull
git switch -c <type>/<scope>/<topic>   # e.g. docs/adr/backend
# ... commit ...
git push -u origin HEAD
gh pr create --base main
```

1. Ask a teammate for a review.
2. Rebase your branch on `main`, then once you have 1 approval, merge with **Rebase and merge** (or `gh pr merge --rebase`).
3. The branch is deleted automatically.

Pushing directly to `main` is rejected by GitHub. Use a branch and a PR.

## Known gaps and next steps

| Gap                                       | Impact                                    | Planned change                                                                                       |
| :---------------------------------------- | :---------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| Stale approvals are not dismissed         | Code pushed after an approval is merged without a second look | Turn on `dismiss_stale_reviews_on_push` if this causes problems.                               |
| Merge methods not yet restricted          | The ruleset and repository settings still allow merge commit and squash, so the linear history is only a convention | Restrict `allowed_merge_methods` to `rebase` in the ruleset and turn off merge commit and squash in the repository settings. Remove "(target)" above when done. |
| No `CODEOWNERS`                           | Any member can approve any area           | Add one when ownership per service or client is clear.                                               |
| Branch not required to be up to date      | Two PRs that each pass can break `main` once combined | Turn on `strict_required_status_checks_policy` once CI checks are required.             |

## Checking the configuration

```bash
gh api repos/Matt4401/area/rulesets                 # list rulesets
gh api repos/Matt4401/area/rulesets/27913169        # full ruleset
gh api repos/Matt4401/area/rules/branches/main      # rules that apply to main
```

If the ruleset changes, update this page in the same PR.
