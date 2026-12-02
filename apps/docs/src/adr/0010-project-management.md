---
status: proposed
date: 2026-12-02
decision-makers: AREA team (4 members)
supersedes: —
superseded-by: —
---

# ADR-0010: Project management method and tools

> **Decision:** **Kanban with milestone deadlines** (no sprints), tracked in **GitHub Projects**, with the code in **Git** on GitHub.
> **Why:** Kanban is what we already know and fits uneven weekly availability; Git is the standard we all use; GitHub Projects keeps the planning next to the code and the pull requests instead of in a separate tool.

## Context

The subject asks for a project management method and tools, chosen and justified at Plan. Four people work on AREA, with fixed deadlines set by the school (Plan, MVP, Final), and very different availability:

- some members work 3 days a week, others 5;
- some work on weekends, others never do.

We already tried sprints on a previous project, and it went badly: a sprint assumes everyone has the same capacity over the same period, which is not our case. Commitments made at sprint planning were missed by whoever had fewer days that week, and the sprint review measured availability more than progress.

How we apply the method day to day (board, WIP limit, rituals) is described in [project management](../project-management/). This ADR records why.

## Decision drivers

1. **Uneven availability**: the method must not assume equal capacity per period.
2. **Fixed external deadlines**: Plan, MVP and Final dates are imposed; the method must make them visible.
3. **Low ceremony**: four people, little time; meetings must produce something.
4. **One environment**: planning, code, reviews and CI in the same place, linked to each other.
5. **Team knowledge**: what we already use well costs nothing to learn.
6. **Cost**: free for a student team.

## Options compared

### Method

|                              | **Kanban + milestones**        | Scrum, 1-week sprints   | Scrum, 2-week sprints   | Waterfall               |
| :--------------------------- | :----------------------------- | :---------------------- | :---------------------- | :---------------------- |
| Uneven availability          | 🟢 **Each member pulls when available** | 🔴 Equal commitment per sprint | 🔴 Same problem, longer | 🟡 Plan fixed upfront |
| Fixed deadlines visible      | 🟢 **Milestones with due dates** | 🟡 Sprints, not deadlines | 🔴 Does not fit the 4-week MVP cleanly | 🟢 Yes |
| Ceremony                     | 🟢 **One weekly 30-min meeting** | 🔴 Planning, review, retro every week | 🟡 Every 2 weeks | 🟢 Low |
| Adapts to change             | 🟢 **Reprioritise at any time** | 🟡 Between sprints | 🟡 Between sprints | 🔴 Poorly |
| Team knowledge               | 🟢 **Our usual method**        | 🔴 Bad past experience  | 🔴 Bad past experience  | 🟡 Theory only |

### Version control

|                     | **Git**                                   | Mercurial              | SVN                         |
| :------------------ | :---------------------------------------- | :--------------------- | :-------------------------- |
| Adoption            | 🟢 **The market leader by far**           | 🔴 Marginal            | 🔴 Legacy                   |
| Branching and PRs   | 🟢 **Cheap branches, PR workflow**        | 🟢 Yes                 | 🔴 Centralised, costly branches |
| Hosting and tooling | 🟢 **GitHub, GitLab, CI, IDEs**           | 🔴 Few hosts left      | 🟡 Some                     |
| Team knowledge      | 🟢 **Daily use, required by Epitech**     | 🔴 None                | 🔴 None                     |

### Management tool

|                              | **GitHub Projects**                     | Linear                  | Jira                     | Trello                 |
| :--------------------------- | :-------------------------------------- | :---------------------- | :----------------------- | :--------------------- |
| Same environment as code     | 🟢 **Issues, PRs, commits, CI linked natively** | 🟡 GitHub integration, separate app | 🟡 Integration, separate app | 🔴 Power-up only |
| Kanban board + milestones    | 🟢 **Yes**                              | 🟢 Yes (cycles, projects) | 🟢 Yes                 | 🟡 Board only          |
| Sub-issues and dependencies  | 🟢 **Native**                           | 🟢 Yes                  | 🟢 Yes                   | 🔴 No                  |
| Setup and learning cost      | 🟢 **None, already on GitHub**          | 🟡 Low                  | 🔴 High                  | 🟢 Low                 |
| Cost                         | 🟢 **Free**                             | 🟡 Free tier limited    | 🟡 Free tier limited     | 🟡 Free tier limited   |

## Decision

- **Method: Kanban with milestone deadlines, no sprints.** It is what we are used to. Each member pulls work from the board when they are available, whether that is 3 or 5 days a week, weekdays or weekends. Milestones carry the fixed dates; a WIP limit keeps work from piling up.
- **Version control: Git.** It is still the leader, it is what we all use, and it is the best fit for a branch and pull request workflow.
- **Management tool: GitHub Projects.** It lives in GitHub, in the same environment as the code, the pull requests and the CI: an issue links to its PR, its commits and its checks without any integration. We do not want to move our organisation to an external tool.

## Security

| Aspect           | Content |
| ---------------- | ------- |
| Attack surface   | One platform (GitHub) holds code, issues, board and CI secrets. A compromised member account reaches all of them. |
| What we get      | GitHub access control per repository, branch protection, required review, audit log, secret scanning. No extra tool with its own accounts and tokens. |
| What we must do  | Two-factor authentication on every member account; branch protection on `main` (one approval, no force-push, see [pull requests](../project-management/pull-requests.md)); no secrets in issues, PRs or the board (SYS-SECRETS). |
| Residual risks   | Dependency on GitHub availability. Issues and board are not versioned like code: a wrong edit is not reviewed. |
| Related features | SYS-SECRETS, SEC-DEPS, SYS-RELEASE |

## Consequences

**Good**

- Nobody is penalised for working fewer days or at different times: progress is measured on the board, not against a sprint commitment.
- One tool, one login: an issue, its branch, its PR and its CI result are linked by default.
- No learning cost and no paid plan.

**Bad**

- Without sprints, no built-in moment to step back. The weekly meeting and the milestone checks must play that role ([rituals](../project-management/rituals.md)).
- Kanban relies on discipline: WIP limits and board updates are not enforced by a sprint boundary.
- GitHub Projects has fewer reporting features (velocity, burndown) than Jira or Linear.

## Confirmation

- [ ] Every issue of the current milestone is on the board with an assignee and a status.
- [ ] Every merged PR is linked to an issue.
- [ ] Each milestone check records what moved and why in the [change log](../project-management/#change-management).

## Related

- [Project management](../project-management/): how the method is applied.
- [ADR-0009: Target customer profile](0009-target-customer.md): the SME profile that also uses GitHub.
- Requirements: [CLAUDE.md](https://github.com/Matt4401/area/blob/main/CLAUDE.md).
