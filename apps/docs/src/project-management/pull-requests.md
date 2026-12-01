# Pull requests

Nobody pushes to `main`. Every change, code or docs, reaches it through a pull request that another member approved. The rules GitHub enforces are described in [repository rules](https://github.com/Matt4401/area/blob/main/apps/workflows/repository-rules.md). This page covers what we do on top of them.

## Lifecycle

```mermaid
flowchart LR
  I[Issue: Ready] --> B[Branch]
  B --> D[Draft PR]
  D --> R[Ready for review]
  R --> A{Approved?}
  A -- changes requested --> D
  A -- yes --> M[Merge]
  M --> C[Issue closed, branch deleted]
```

1. Pick an issue from **Ready**, assign yourself, move it to **In progress**.
2. Create a branch from an up-to-date `main`.
3. Commit in small steps and open a **draft** PR early.
4. Mark it ready when the checklist below is true, and request reviewers.
5. Fix the review comments, then merge once you have **one approval**.

## Branches

```text
<type>/<scope>/<topic>
```

| Part | Value | Example |
| --- | --- | --- |
| type | Conventional Commits type: `feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `ci` | `feat` |
| scope | The area touched: `server`, `web`, `mobile`, `github-connector`, `adr`, `github` | `web` |
| topic | Short kebab-case slug | `workflow-builder` |

Real examples from the history: `docs/adr/android`, `chore/github/issue-templates`, `docs/claude-md/adr-index`. Branches are short-lived. Merged branches are deleted automatically.

## Commits

[Conventional Commits](https://www.conventionalcommits.org/), as in the repository history:

```text
feat(web): add workflow builder canvas
docs(adr): add ADR-0007 Android client technology
chore(ai-tooling): add open-pr skill and pull request template
```

- One logical change per commit. The subject is imperative and under 72 characters.
- Do not commit secrets, `.env` files or personal agent settings (`.claude/settings.local.json`).

## Opening the PR

The template at `.github/pull_request_template.md` has four sections, all required:

| Section | Content |
| --- | --- |
| Summary | What the PR does and why, in one or two sentences |
| Changes | One bullet per notable change |
| Test plan | What was actually run or checked. Never claim a test that was not run. |
| Related issues | `Closes #N` if merging completes the issue, `Refs #N` if not, or `None` |

Conventions applied to every PR:

- **Title**: Conventional Commits, same shape as the branch.
- **Assignee**: the author.
- **Labels**: the same component and concern labels as the issue.
- **Draft first**: open as a draft, mark ready when it can be reviewed.
- **No project, no milestone**: both live on the issue.
- **Security features**: add a `Security evidence` section with the seven points of the evidence template (feature, attack scenario, reproduction, observed evidence, protection, verification, limits).

The `open-pr` agent skill in `.claude/skills/open-pr` applies these conventions automatically. Doing it by hand gives the same result.

### Ready for review checklist

- [ ] The PR does one thing and the diff is readable. Split it if it is not.
- [ ] Acceptance criteria of the linked issue are met, or the PR says which part it covers (`Refs #N`).
- [ ] Tests, OpenAPI, `about.json` and docs are updated where they apply.
- [ ] Lint, tests and build pass locally. Once CI exists, they pass there.
- [ ] No unrelated files, no secrets, no leftover debug code.

## Review

- Every PR needs **1 approval** from another member.
- A review is requested from everyone who knows the area, and the first available person takes it.
- **Reviewing comes before starting new work.** Aim to give a first answer within one working day. If you cannot, say so in Discord so someone else can pick it up.
- Review for correctness, fit with the ADRs, tests, and whether a newcomer could understand the change. Prefer questions to orders.
- Mark comments that must be fixed before merge ("blocking") and comments that are only suggestions ("nit").
- Review is also how the team learns the whole product, which the defense requires. Read the code you approve.

Rules enforced by GitHub, not by habit: one approval, no force-push to `main`, no direct push, and the branch is deleted on merge. Conversation resolution and stale-review dismissal are **off**, so reviewers and authors rely on trust for small follow-up commits.

## Merging

We keep a **linear history** on `main`: **rebase and merge** is the only method we use.

- Before merging, rebase your branch on `main` and resolve conflicts locally, then use **Rebase and merge**.
- **No merge commits and no squash.** Commits are written to be read, so keep them meaningful and clean them up with an interactive rebase before the PR is ready.
- The author merges once the approval is in and the checklist is true. Auto-merge is off.
- After the merge, check that the issue closed and moved to **Done**.

See [repository rules](https://github.com/Matt4401/area/blob/main/apps/workflows/repository-rules.md) for what GitHub enforces.

## Stacked and dependent PRs

If your work depends on a PR that is not merged yet, open the new PR against the first branch instead of `main`, and say so in the description. When the first one is rebased onto `main`, rebase the second onto `main` too and retarget it. Prefer splitting the work so that this is rare.

## Docs-only PRs

They follow the same rules. The docs workflow builds the site and fails on dead internal links, so run `pnpm --filter @area/docs build` before opening the PR. If a change alters a repository rule, update the [repository rules](https://github.com/Matt4401/area/blob/main/apps/workflows/repository-rules.md) page in the same PR.

## Known gap

No status check is required yet, so a green merge button does not mean green tests. Until CI is added to the ruleset (MVP milestone), the author runs lint, tests and build locally and says so in the **Test plan**.
