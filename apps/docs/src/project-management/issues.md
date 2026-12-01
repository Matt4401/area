# Issues and board

Every piece of work is a GitHub issue, and every issue is on the **Area Organization Project** board.

## Issue types

Templates live in [`.github/ISSUE_TEMPLATE/`](https://github.com/Matt4401/area/tree/main/.github/ISSUE_TEMPLATE).

| Type | Template | Title prefix | Label | Use for |
| --- | --- | --- | --- | --- |
| Epic | `epic.yml` | `epic: ` | `epic` | A block of value: a catalogue feature, a connector, an area of the common base |
| Feature | `feature_request.yml` | `feat: ` | `enhancement` | One deliverable piece of an epic, or a small standalone capability |
| Bug | `bug_report.yml` | `fix: ` | `bug` | Something that does not work as specified |

Titles follow Conventional Commits, so that issue, branch, commit and PR share the same vocabulary.

## Hierarchy

```mermaid
flowchart TD
  M[Milestone<br/>M02 - Minimum Viable Product] --> E1[epic: ENG-ASYNC]
  M --> E2[epic: GitHub connector]
  E1 --> F1[feat: broker topology]
  E1 --> F2[feat: worker restart safety]
  E2 --> F3[feat: GitHub OAuth2]
  E2 --> F4[feat: new-issue Action]
  F1 -. blocked by .-> F0[feat: Docker Compose base]
```

- An **epic** owns the acceptance criteria of a whole block. For a catalogue feature, copy every criterion from the catalogue: the epic is done only when all of them are observable.
- A **sub-issue** is a unit that one person can finish and one PR can deliver. Create it from the epic with **Create sub-issue**, so the board shows the *Parent issue* and *Sub-issues progress* fields.
- **Dependencies** are expressed with GitHub's *blocked by* relation, not only in prose, so the order of work is visible.
- Each sub-issue carries its **own milestone**. The epic does not.

Each sub-issue belongs to a [milestone](milestones), a checkpoint with a due date.

## Labels

| Group | Labels |
| --- | --- |
| Kind | `epic`, `enhancement`, `bug`, `documentation`, `tests` |
| Component | `server`, `connector`, `messaging`, `workflow`, `web-client`, `mobile-client` |
| Concern | `auth`, `security`, `accessibility`, `deployment`, `ci-cd`, `ai-tooling` |
| State | `to precise`: scope or technology not decided, needs investigation before work starts |

An issue labelled `to precise` does not leave *Backlog*. Investigate first, then update the issue and remove the label.

## The board

### Status

| Status | Meaning | Moves on when |
| --- | --- | --- |
| **Backlog** | Known, not yet ready | It has a description, acceptance criteria and a size |
| **Ready** | Can be picked up by anyone | Someone assigns themselves and starts |
| **In progress** | One person is working on it | A PR is opened |
| **In review** | A PR is open and waiting for review or fixes | The PR is merged |
| **Done** | Merged and acceptance criteria checked | Closed |

Moving to **Done** is done by closing the issue through the PR (`Closes #N`), not by dragging the card.

### Fields

| Field | Values | Use |
| --- | --- | --- |
| Priority | `P0`, `P1`, `P2` | `P0` blocks other people or the milestone. `P1` is needed for the milestone. `P2` is nice to have. |
| Size | `XS`, `S`, `M`, `L`, `XL` | Rough effort. Anything `XL` is split into sub-issues before it leaves *Backlog*. |
| Estimate | number | Optional, in hours, for the work that must be scheduled precisely |
| Start date, Target date | dates | Used by the roadmap view for scheduled work |
| Milestone | `M02.x` | The checkpoint the issue belongs to |

### WIP limit

Kanban only works if work is finished before new work is started.

- At most **2 issues per person** in *In progress*.
- *In review* is not counted, but it should be emptied first: reviewing a teammate's PR comes before starting new work (see [review rules](pull-requests#review)).

### Pull requests are not on the board

A PR never has a project or a milestone. The linked issue carries both. The PR is tied to its issue with `Closes #N` or `Refs #N` in the description.

## Definition of done

An issue is done when all of the following hold.

- Its acceptance criteria are checked, and each one is observable (a command, a test, a screen), not asserted.
- The change is merged to `main` through a reviewed PR.
- Tests are added or updated, and CI is green once CI exists.
- The OpenAPI description and `about.json` are updated when an endpoint, a Service, an Action or a REAction changed.
- Documentation is updated: `README.md`, `HOWTOCONTRIBUTE.md` or an ADR, as the change requires.
- Both languages are covered for user-facing text, and accessibility (WCAG AA) is checked for UI changes.
- For a `SEC-*` feature, the [security evidence note](https://github.com/Matt4401/area/blob/main/CLAUDE.md) exists.

These are the *Verification* checkboxes of the feature template. Tick only what applies, and say why when you skip one.
