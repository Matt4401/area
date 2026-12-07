# Milestones

Milestones are the checkpoints of the Kanban flow. Each has a due date.

| Milestone | Due |
| --- | --- |
| M02.1 - Foundations | 2026-12-03 |
| M02.2 - Accounts and connections | 2026-12-09 |
| M02.3 - Workflows | 2026-12-13 |
| M02.4 - Github & Discord connectors | 2026-12-14 |
| M02 - Minimum Viable Product | 2026-12-15 |

An issue that misses its milestone is re-planned in the open: move it, say why in a comment, and add a row to the [change log](index#change-management) when it affects scope.

## Subject milestones

The Epitech subject sets three deliverable milestones. The dated table above is our internal breakdown of the MVP.

1. **Plan** (week 1): three technology selection documents (front-end, back-end, persistence) comparing options incl. security, backed by exploratory code; selection of additional features with learning rationale and owners; one architectural question per member; full task breakdown (actionable, scheduled, assigned, dependencies); project management method and tools.
2. **MVP** (week 4): reproducibly deployable product; end-to-end workflow with a trigger, ≥ 2 reactions and a condition; first technical docs; updated plan with analysis of changes; observable progress on ≥ 1/3 of selected catalogue points; last chance to change the feature selection. CI runs lint, tests and build on every contribution with visible failures; OpenAPI covers MVP endpoints.
3. **Final**: complete product with all selected features; up-to-date docs; accessibility audit for both clients; final planning artifacts; post-mortem; live demo and technical defense. CI runs lint, tests, build **and deploys without manual steps**. Tests prove OpenAPI matches the implementation. Keep fallback recordings for demos relying on unreliable third parties.

Decisions may change when evidence invalidates them, as long as the change, reason and consequences are documented.

## Quantities

M is the number of members. Counts are based on the **less complete client**. Unfinished features count for nothing. Quality over quantity.

- **S** (services available on both clients) ≥ 1 + M, at least half requiring OAuth2.
- **A + R** (Actions + REActions) ≥ 2·M + 2.
- **D** (sum of difficulty of selected additional features) ≥ 2·M.

## Documentation deliverables

- `README.md`: setup, operation, public API.
- `CONTRIBUTING.md`: how to contribute, including how to add Services, Actions, REActions and workflow nodes.
- Technical docs: workflow model and failure semantics; persistence model and key data structures; selected additional features and where each acceptance criterion is observable; architectural decisions with alternatives, consequences and revisions.
- Each member identifies a significant technical question at Plan and, by Final, defends one architectural decision they contributed to (need, alternatives, evidence, decision, trade-offs, observed result).
