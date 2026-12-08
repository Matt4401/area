# Project management

How the four of us plan, track and ship the AREA project: the method, the tools, who does what, and where each kind of information lives.

| Page | Covers |
| --- | --- |
| [Issues and board](issues) | Issue types, epics and sub-issues, labels, the GitHub Project, the definition of done |
| [Milestones](milestones) | The checkpoints and what each one delivers |
| [Commits](commits) | Commit message format, atomic commits, fixups, git hooks |
| [Pull requests](pull-requests) | Branches, PR template, review, merge |
| [Repository rules](repository-rules) | What the GitHub ruleset enforces on `main`, and why |
| [Continuous integration](ci) | The checks every pull request runs, and how to add one |
| [Rituals](rituals) | Discord chat, meetings, how decisions are recorded |

## Method

We use **Kanban with milestone deadlines**, and no sprints. Why this method, Git and GitHub Projects: [ADR-0010](../adr/0010-project-management.md).

- Work flows through one board, one column at a time, with a limit on how much can be in progress (see [WIP limit](issues#wip-limit)).
- Time is bounded by GitHub **milestones** that end on fixed dates, not by fixed-length iterations. The subject's own deadlines (Plan, MVP, Final) already cut the project into slices of different lengths, so a sprint cadence would add ceremony without adding information.
- Each milestone is a checkpoint: what is not done at its due date is re-planned, not silently carried over (see [change management](#change-management)).

### Why not sprints

| Option | Why not |
| --- | --- |
| Scrum, 1-week sprints | Four people, a hard MVP date and a Final of different length. Planning, review and retrospective every week would cost more than the coordination they give. |
| Scrum, 2-week sprints | Does not fit the 4-week MVP cleanly, and the second half of the project has no natural cut. |
| Kanban without dates | Nothing forces a prioritisation before the MVP and Final deadlines. Milestones give that. |

## Tools

| Tool | Used for | Source of truth for |
| --- | --- | --- |
| **GitHub Issues** | Work items: epics, features, bugs | What needs doing, who owns it, why |
| **GitHub Project** (*Area Organization Project*) | Board, priorities, sizes, dates | Status of every issue |
| **GitHub Pull Requests** | Code and docs review | What changed and who approved it |
| **GitHub Actions** | [CI](ci) (format, lint, typecheck, tests, build, commit messages), docs deploy, repository mirror | Whether a change is safe to merge |
| **`apps/docs`** (this site) | Developer documentation, ADRs, MVP scope, this page | How the product and the project work |
| **[Notion](https://app.notion.com/p/AREA-421c3d27ed32805ca8e9d9eeaa08d57f)** | Knowledge base: meeting notes, research, drafts, brainstorms | Anything that is not yet a decision or a deliverable |
| **Discord** (group chat) | Day-to-day communication, notifications | Nothing. Anything that matters is copied to an issue, a PR or the docs. |

### Where does it go

| Kind of information | Goes in |
| --- | --- |
| A task or a bug | A GitHub issue |
| A decision about architecture or technology | An [ADR](../adr/) in a PR |
| A decision about how we work | This section of the docs, in a PR |
| A change of scope | The issue concerned, plus the [change log](#change-management) |
| Meeting notes, research, drafts | Notion, linked from the issue when relevant |
| A quick question or a heads-up | Discord chat |

A rule of thumb: if someone who did not read Discord or Notion would need it to understand the repository, it belongs in GitHub or in `apps/docs`.

## Roles and ownership

There is no fixed lead. Ownership is attached to **epics**: the assignee of an epic owns its outcome, writes its acceptance criteria and answers for it at the defense.

| Member | GitHub | Architectural question |
| --- | --- | --- |
| Charles Mahoudeau | `Charles-Mahoudeau` | to fill |
| Ethan Charpentier | `EthanCharpentier667` | to fill |
| Matt | `Matt4401` | to fill |
| Noé Caillaud | `noecaillaud` | to fill |

### Architectural question

The subject asks each member to identify one significant technical question at **Plan**, and to defend one architectural decision they contributed to at **Final** (need, alternatives, evidence, decision, trade-offs, observed result).

- The question is recorded in the table above and as an issue labelled `documentation`.
- The answer is an [ADR](../adr/) whose author is that member, backed by a proof of concept or a measurement.
- A question can lead to several ADRs. The one defended at Final is the one the member contributed to most.

## Change management

The subject wants an updated plan with an analysis of changes at MVP, and allows one revision of the feature selection at MVP. Every change of scope is therefore written down.

1. Say what changes on the issue or epic (a comment is enough for a small change).
2. For anything that touches a catalogue feature, the quantities (S, A + R, D) or a milestone date, add a row below in the same PR that changes the plan.

| Date | Change | Reason | Consequence |
| --- | --- | --- | --- |
| | | | |

## Tracking the quantities

The subject sets thresholds that depend on the number of members M = 4, counted on the less complete client. Unfinished features count for nothing.

| Quantity | Threshold | Where it is tracked |
| --- | --- | --- |
| S (services on both clients) | 1 + M = 5, at least half with OAuth2 | Epics labelled `connector` |
| A + R (Actions and REActions) | 2·M + 2 = 10 | Sub-issues of each connector epic |
| D (difficulty of additional features) | 2·M = 8 | Epics with a catalogue identifier, sized by the catalogue difficulty |

A feature is counted only when every acceptance criterion of its epic is checked.
