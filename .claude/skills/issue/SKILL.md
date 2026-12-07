---
name: issue
description: Opens and manages GitHub issues following this repo's convention (issue forms, `type: summary` titles, epics and sub-issues, blocked-by relations, inferred labels and milestone, project, contextual assignee, `to precise` gate, closing with evidence). Use whenever an issue is about to be created, split, triaged, updated, commented or closed, and for requests like "open an issue", "create a ticket", "split this into issues", "close #N" or "what is left on epic #N".
---

# Issues

Every issue in this repo follows the same convention. Use the `gh` CLI for everything (never the GitHub MCP tools). Issue text is in English. Only the confirmations marked below need the user; everything else is automatic.

## 1. Pick the operation

- **Create** (feature, bug, chore, docs, tests, epic): section 2 to 7.
- **Split** an existing issue or plan into several: section 2 (sizing) then create each.
- **Triage / update** (labels, milestone, assignee, body, relations): section 8.
- **Comment / close**: section 9.
- **Report on an epic**: `gh api repos/{owner}/{repo}/issues/<n>/sub_issues --jq '.[] | "\(.state) #\(.number) \(.title)"'`.

## 2. Epic or plain issue

A leaf issue is **one PR, one owner, one milestone**. Work that needs several PRs is an **epic** with sub-issues; never one fat issue. An epic groups a block of value (a catalogue feature, a connector, a common base area) and is done only when every acceptance criterion is observable.

Order of creation for new work: epic first, then its sub-issues, then the relations (section 6).

## 3. Preconditions

1. **Duplicates**: search before drafting.
   ```bash
   gh issue list --state all --limit 100 --json number,title,state,labels,body
   ```
   On a close match, ask with `AskUserQuestion` (single select): *update the existing issue* / *create and link it (`Related to #N` in the body)* / *create anyway*. Closed matches count: reopening or linking beats duplicating.
2. **Decision gate**: if the solution depends on a technology or design choice that no ADR in `apps/docs/src/adr/` settles, apply the `to precise` label (section 5) and say in "Proposed solution" that an ADR or investigation is needed. Work must not start on a `to precise` issue: resolve it first, then remove the label (section 8).
3. Read `CLAUDE.md` when the issue concerns a catalogue feature: copy its acceptance criteria verbatim and never invent criteria for it.

## 4. Template, title and body

Read the form from `.github/ISSUE_TEMPLATE/` at run time; it is the source of truth for the fields. Keep the form's headings and fill every field from real context. Never leave placeholders, never invent facts.

| Kind | Form | Title prefix |
|---|---|---|
| New capability, connector, Action/REAction, node | `feature_request.yml` | `feat: ` |
| Defect | `bug_report.yml` | `fix: ` |
| Block of value split in sub-issues | `epic.yml` | `epic: ` |
| chore, docs, tests, refactor, ci, build | `feature_request.yml` (Kind = Tooling / infrastructure or Other) | the Conventional Commits type, e.g. `chore: `, `docs: ` |

Title: `type: lowercase summary`, no scope by default. Add a scope only to disambiguate, e.g. `chore(web): ...`. Imperative or noun phrase that names the outcome, no trailing period, under 72 characters.

`gh issue create` does not render YAML forms, so rebuild the body as Markdown: one `### <label>` heading per form field, in the form's order, with the answer below it. Write "None." for an optional field with no answer, as existing issues do. Drop nothing.

- Acceptance criteria are observable checks as `- [ ]` boxes. Never write a criterion nobody can verify.
- Dependencies: `Blocked by #N` text **and** the real relation (section 6).
- Bug reports: reproducible steps, redacted logs, **never real credentials, tokens or personal data**.
- Security (label `security` or a `SEC-*` item): add the 7 evidence points from `CLAUDE.md` as an acceptance checklist (Feature, Attack scenario, Reproduction, Observed evidence, Protection, Verification, Limits).

## 5. Labels, milestone, assignee, project

**Labels**: only existing ones (`gh label list`). **Never create a label.** Infer silently and combine:

| Signal | Label |
|---|---|
| new capability, `feat`, `chore` that adds something | `enhancement` |
| defect | `bug` |
| docs, ADRs, README | `documentation` |
| test work | `tests` |
| `apps/core`, shared back-end packages | `server` |
| connector services | `connector` |
| web client | `web-client` |
| Android client | `mobile-client` |
| broker topology, message contracts, outbox | `messaging` |
| workflow model, validation, engine, hooks | `workflow` |
| Dockerfile, compose, Kubernetes | `deployment` |
| CI | `ci-cd` |
| OIDC, OAuth, login, tokens | `auth` |
| crypto, secrets, SSRF, rate limits | `security` |
| WCAG, a11y | `accessibility` |
| translations | `i18n` |
| `.claude/`, skills, agent config | `ai-tooling` |
| epic | `epic` (plus the labels of its area) |
| solution undecided (section 3) | `to precise` |

If nothing fits, apply none rather than guess.

**Milestone**: `gh api repos/{owner}/{repo}/milestones --jq '.[] | "\(.number) \(.title) due \(.due_on)"'`. Infer from the topic and, above all, from dependencies: an issue lands in the same milestone as its blockers or later, never earlier. A sub-issue carries its own milestone. If the choice is ambiguous, ask with `AskUserQuestion` (max 4 options, closest due dates first). Never create a milestone.

**Assignee** depends on context:
- Issue for what the user is doing now or within the hour (in the flow): assign the caller, `--assignee @me`.
- Issue "for later" (backlog, idea, follow-up found while working): **no assignee**, unless the user names one.
- Unsure which of the two: ask. For an epic, the assignee is the epic's owner; ask if not stated.

**Project**: every issue goes in the team project (PRs never do).
```bash
gh project list --owner <owner>                 # find the project number
gh issue create ... --project "<project title>"
```
If `--project` fails, add it afterwards with `gh project item-add <number> --owner <owner> --url <issue url>`. If the `project` scope is missing, tell the user to run `! gh auth refresh -s project`.

## 6. Create, then relations

1. **Show the draft** (title, labels, milestone, assignee, project, full body) and ask once to confirm, with `AskUserQuestion`: "Create" / "Edit first". Creating several issues from one plan: show them all in one message and confirm once. Skip the question only when the user already approved this exact draft.
2. Write the body to a temp file in the scratchpad, not inline:
   ```bash
   gh issue create --title "<title>" --body-file <file> \
     --label "<l1>" --label "<l2>" --milestone "<title>" \
     --assignee @me --project "<project>"
   ```
   Omit `--assignee` when unassigned. Never pass an empty flag.
3. **Sub-issue**: attach to its epic. The API wants the child's numeric `id`, not its number.
   ```bash
   CHILD=$(gh api repos/{owner}/{repo}/issues/<child> --jq .id)
   gh api repos/{owner}/{repo}/issues/<epic>/sub_issues -f sub_issue_id="$CHILD"
   ```
4. **Blocked by**: set the real relation for every `Blocked by #N` in the body.
   ```bash
   BLOCKER=$(gh api repos/{owner}/{repo}/issues/<blocker> --jq .id)
   gh api repos/{owner}/{repo}/issues/<issue>/dependencies/blocked_by -f issue_id="$BLOCKER"
   ```
5. Verify: `gh issue view <n> --json labels,milestone,assignees,projectItems` and `gh api .../issues/<n> --jq .parent_issue_url`. Fix what is missing.

## 7. Report (create)

Reply with the issue URL(s), title, labels, milestone, assignee (or "unassigned"), project, parent epic, blockers. Mention anything left unset and why.

## 8. Triage and update

- Read the issue first (`gh issue view <n> --json ...`); never overwrite a body blindly. Edit with `gh issue edit <n> --body-file ...`, `--add-label`, `--remove-label`, `--milestone`, `--add-assignee`, `--remove-assignee`.
- **Scoped now?** When the ADR or investigation behind a `to precise` issue lands: rewrite "Proposed solution" and the criteria, link the ADR, then `--remove-label "to precise"`.
- Changing a blocker's milestone: re-check the milestones of everything it blocks (section 5).
- Moving work between epics: remove the old sub-issue link (`DELETE .../issues/<epic>/sub_issues` with `sub_issue_id`) before adding the new one.
- Never rename or relabel other people's issues without being asked; propose it.

## 9. Comment and close

- **Progress comment**: facts only (what changed, link to the PR or commit, what remains). No narration.
- **Prefer PR auto-close**: the PR body says `Closes #N` (see `open-pr`). Do not close by hand an issue that a pending PR will close.
- **Manual close** only for `not planned` or `duplicate`, or work finished with no PR (decision, ADR merged elsewhere). Always give the reason: `gh issue close <n> --reason completed|"not planned" --comment "<why>"`. For a duplicate, link the surviving issue.
- **Before closing as completed**:
  1. Read every acceptance criterion and check it is observable now (code, test, doc, running stack). Do not tick what you cannot verify; tell the user which criterion is not met instead of closing.
  2. Tick the boxes in the body (`gh issue edit <n> --body-file ...`).
  3. Closing comment with the evidence: PR, commit, doc page or command where each criterion can be observed.
- **Epic ripple**: after closing a sub-issue, list the epic's sub-issues. If none is left open, tell the user the epic is ready for review against its own criteria. Do not close an epic on its sub-issues alone; its criteria are checked as in the step above.
- Reopen with `gh issue reopen <n> --comment "<why>"`, never a new duplicate.
