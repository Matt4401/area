---
status: proposed
date: 2026-12-13
decision-makers: AREA team
supersedes: —
superseded-by: —
---

# ADR-0022: Workflow model

> **Decision:** a workflow is **one flat map of nodes by id, each pointing to its successor** (`next`, or `then` / `else` for a condition), with generated immutable ids, conditions made of **rules** (no expression language), validation as **pure functions in `packages/contracts`**, and a stored `status` separate from `enabled`.
> **Why:** the shape makes the structural rules (linear chain, one condition, no merge) cheap to check, keeps the JSON flat for the API and the Builder, and gives the engine ([#31](https://github.com/Matt4401/area/issues/31)) a graph it can walk with one lookup per step.

## Context

[requirements](../requirements.md) fix what a workflow is: a trigger, then a linear chain of reactions, with at most one condition (two branches, never nested, never merged). Nodes pass data with `{{ node.key }}` references, and structural validity is checked when the workflow is saved. The MVP stores graphs as typed JSONB ([MVP scope](../mvp.md)). The schema, the validators, the storage, the API, the Builder and the engine all depend on the same model, so it is written down before any of them lands (issue #103).

## Decision drivers

1. **The structural rules are hard to break**, and cheap to check on save.
2. **References to earlier nodes can be checked** against the catalogue's declared outputs ([ADR-0020](0020-service-catalogue-and-about-json.md)).
3. **The Builder and the API edit one node at a time**: insert, remove, change a parameter, with small diffs on `PUT`.
4. **Flat, non-recursive JSON** that Zod, OpenAPI ([ADR-0017](0017-openapi-generation-from-zod-contracts.md)) and JSONB handle without special cases.
5. **Room to grow** past the MVP rules (merging branches, several conditions) without a new storage format.

## Options compared

How the graph is shaped drives the validators, the storage and the Builder.

- **Nodes with successor pointers** (chosen): one `nodes` map keyed by node id; each node holds `next`, or `then` / `else` for a condition. No edge list.
- **Nodes + edges**: one `nodes` map and one `edges` list of `{ from, to, branch? }`.
- **Nested tree**: the workflow is a chain; a condition holds its two branches as nested chains.

### Weighted decision matrix

Scores go from 1 (poor) to 5 (best). Weights come from the decision drivers: **3** = must-have, **2** = important, **1** = nice to have. **Total = Σ (weight × score)**. The last row recomputes with every weight at 1, to check the result does not depend on the weights we chose.

| Criterion | Weight | 1 means | 3 means | 5 means |
| :-- | :-: | :-- | :-- | :-- |
| 1. Structural rules hard to break | 3 | A node can have several successors, and merges, cycles and nesting are all expressible | Merges and cycles are expressible; a node has one successor | Merges and cycles cannot be written |
| 2. References checkable | 3 | Finding the earlier nodes of a node needs a graph search | Walk from the trigger, checking that no node is reached twice | Earlier nodes are the ancestors in the structure itself |
| 3. One-node edits, small diffs | 2 | Moving a node rewrites a nested structure | Insert or remove touches the node and one pointer, plus an edge list to keep in step | Insert or remove touches the node and one pointer |
| 4. Flat, non-recursive JSON | 2 | Recursive schema | Flat but a node map and an edge list that must agree | One flat map, no recursion |
| 5. Room to grow | 1 | Merges or several conditions need a new format | Needs an extra field | Already expressible |

| Criterion | Weight | **Nodes with successor pointers** | Nodes + edges | Nested tree |
| :-- | :-: | :-: | :-: | :-: |
| 1. Structural rules hard to break | 3 | **3** | 2 | 4 |
| 2. References checkable | 3 | **4** | 2 | 5 |
| 3. One-node edits, small diffs | 2 | **4** | 3 | 2 |
| 4. Flat, non-recursive JSON | 2 | **5** | 4 | 3 |
| 5. Room to grow | 1 | **4** | 5 | 2 |
| **Weighted total** (max 55) | | **43** | 31 | 39 |
| Equal weights (max 25) | | **20** | 16 | 16 |

Score notes:

- **Structural rules hard to break**: in a tree a merge cannot be written, but a condition inside a branch still can; with pointers a merge (two nodes with the same successor) and a cycle can, so the validator rejects them; with an edge list a node can also have several outgoing edges.
- **References checkable**: in a tree the earlier nodes are the ancestors; with pointers they are found by walking from `trigger`, which is a single path while merges are refused; with edges the validator first builds an adjacency map.
- **One-node edits, small diffs**: a tree changes depth when a node moves into a branch; edges must be kept in step with the nodes. Not tested here.
- **Flat, non-recursive JSON**: a tree needs a recursive Zod schema, which OpenAPI generation handles poorly (not tested here).

**Limit of this result**: pointers lead the tree by 4 points, resting on one-node edits and flat JSON; the tree wins the two structural criteria. Lowering any single weight from 3 to 1 keeps pointers first (37 to 31 on structural rules, 35 to 29 on references), and so does lowering the edits weight from 2 to 1 (39 to 37) or the flat-JSON weight (38 to 36). Equal weights agree, 20 to 16. The cost is that the validator must reject merges and cycles explicitly, which a tree would make impossible to write.

## Decision

### Graph

A workflow stores a `graph`: `{ nodes: { [id: string]: Node }, nextNodeId: number }`. There is no edge list. The id is the key and is not repeated inside the node, so two nodes cannot share an id and a node is found with one lookup (`nodes.node_2`). Key order carries no meaning: the graph is walked by pointers. This differs from the "one `nodes` list" wording of issue #103; a list would need a uniqueness rule and a scan for every lookup. Every node points to its successor, and `null` means the workflow ends there.

| Kind | Successor fields |
| :-- | :-- |
| `trigger`, `reaction` | `next`: node id or `null` |
| `condition` | `then` and `else`: node id or `null` each |

A **null branch is valid**: that side of the condition ends the run successfully.

A node is `{ kind, ref, params }` plus its successor fields:

- `kind`: `trigger`, `reaction` or `condition`.
- `ref`: a catalogue node id (`<service>.<name>`, [ADR-0020](0020-service-catalogue-and-about-json.md)). A condition is not a catalogue node, so its `ref` is `null`.
- `params`: the node's parameters. For `trigger` and `reaction`, values may contain `{{ node.key }}` or `{{ str(node.key) }}`. A reference replaces data only: `str` is the only function, it takes one reference and no literal, and it cannot be nested. A parameter that is exactly one reference keeps the native type of the value; `str()` forces a string, and a reference inside longer text renders as text. A substituted value is never scanned again. A `{{` that does not open a valid reference, a stray `}}` and a function other than `str` are errors (`invalid_reference`, `unknown_function`). Write `\{{` for a literal `{{`, `\}}` for a literal `}}` and `\\` for a backslash.

### Ids

- The trigger's id is always `trigger`. Every other node is `node_<n>`.
- Ids are **generated** by whoever creates the node, are **immutable**, and are **never reused**. `graph.nextNodeId` is a monotonic counter stored in the graph JSON: creating a node takes the counter's value and increments it, and deleting a node never lowers it.
- There are no user-defined ids or aliases in the MVP. A reference such as `{{ node_2.file_id }}` therefore stays correct when the user renames a node's label.

Alternatives considered: ids derived from position (renumbered when a node is inserted, which breaks every reference after it), UUIDs (unreadable in `{{ }}` references), and user-chosen aliases (a uniqueness and rename problem for no MVP need).

### Condition

A condition's `params` hold one `join` (`AND` or `OR`) and a list of `rules`. A rule is `key` + `operator` + `value`:

- `key` is a reference path such as `trigger.title`, checked like any other reference.
- `operator` is one of `eq`, `neq`, `contains`, `starts_with`, `gt`, `gte`, `lt`, `lte`, `is_null`, `not_null`, `empty`, `not_empty`.
- `value` is a string, a number or a boolean (not used by `is_null`, `not_null`, `empty` and `not_empty`).

Example: "the issue title or one of its labels contains `bug`", the condition of the [demo workflow](0006-mvp-service-split.md#demo-workflow-issue-triage), as the `params` of the condition node:

```json
{
  "join": "OR",
  "rules": [
    { "key": "trigger.title", "operator": "contains", "value": "bug" },
    { "key": "trigger.labels", "operator": "contains", "value": "bug" }
  ]
}
```

- `key` is a reference path like the ones in `{{ }}`, written without the braces. It must point to a key declared by an earlier node.
- `join` is `AND` (every rule must match) or `OR` (one rule is enough). A single rule still has a `join`.
- `is_null`, `not_null`, `empty` and `not_empty` take no `value`: `{ "key": "trigger.assignee", "operator": "is_null" }`. An absent key counts as null. `empty` matches `null`, `""`, `[]` and `{}` (never a number or a boolean); `not_empty` is its negation.
- `eq` and `neq` are strict: values of different types are not equal, with no coercion. `contains` takes a string with a string, or an array with a scalar. `starts_with` takes two strings. Any other operand type is a `type_mismatch`.
- `gt`, `gte`, `lt` and `lte` compare finite numbers (`gte` and `lte` include the value): `{ "key": "trigger.comments", "operator": "gt", "value": 5 }`.

There is **no expression language** (composable expressions are left for after the MVP, with their own ADR): rules joined by a single `AND` or `OR`, and no nesting of groups. Alternatives considered: an expression string (needs a parser and an evaluator, and a path towards evaluating user input as code, which the requirements forbid) and arbitrary AND/OR trees (a recursive schema for a case the MVP does not need).

### Validation

Validators are **pure functions in `packages/contracts`**, so the web Builder and `core` share one implementation. The catalogue is a parameter, never fetched inside the function.

- A **draft save** checks the Zod schema only: shapes and types.
- Structural rules and reference rules run on every save and set `status`; they run again when the workflow is enabled.
  - Structural: one `trigger`, reachable from nothing; every `next`, `then` and `else` is a key of `nodes`, and the key `trigger` holds the trigger; no cycle; no merge (each node has one predecessor); at most one condition and not nested; a condition has `then` and `else` fields (either may be `null`).
  - References: `ref` exists in the catalogue and has the right kind; every parameter is valid for its descriptor; every `{{ node.key }}` points to an **earlier** node and to a key that node **declares**. A reference to an unknown node or an undeclared key is an error, never ignored.
- An **enabled workflow refuses an invalid save** with `422` ([ADR-0017](0017-openapi-generation-from-zod-contracts.md) problem details).

Alternatives considered:

- **Validators inside `core` only**: the Builder would learn of an error after a round trip and the rules would be written twice if a client wanted instant feedback. Rejected: the functions are pure, so sharing them costs nothing.
- **Fetching the catalogue inside the validator**: couples the rules to the catalogue module and makes them hard to test. Rejected: the catalogue is a parameter.
- **Rejecting every invalid save, drafts included**: a user could never save work in progress. Rejected: drafts check the schema only.

What happens when a declared key has no value at run time belongs to the engine ([#31](https://github.com/Matt4401/area/issues/31)) and is described in the [MVP runtime semantics](../mvp.md#runtime-semantics).

### Storage and API

- `status` is `draft` or `valid` and is **stored**, so the list can show it without revalidating. `enabled` is a **separate column**: a draft cannot be enabled.
- `graph` is typed JSONB ([ADR-0005](0005-orm.md)).
- `layout` (amended 2026-12-15, [#246](https://github.com/Matt4401/area/issues/246)) is a second JSONB column, `{ [nodeId]: { x, y } }`: where the Builder draws each node. It is optional on `POST` and `PUT` and always returned (`{}` when none). The validators and the engine never read it, so it changes neither `status` nor the errors. On save, positions of ids that are not nodes of the graph are dropped. It is kept apart from `graph` because positions are a view of one client, not part of what runs: a node moved on the canvas must not look like a change to the workflow's logic, and the graph stays the exact JSON the validators and the engine share. Saving it still goes through `version`, like any other save.
- `version` is an integer checked on `PUT`: a stale `version` answers `409`, so two editors never overwrite each other silently.
- Deletion is a **soft delete**.
- A workflow owned by someone else answers **`404`**, never `403`, so ids do not reveal what exists.

Alternatives considered:

- **Derive `status` on read**: no stale value, but every list revalidates every graph against the catalogue. Rejected: the stored value is refreshed on each save and each enable. A catalogue change that invalidates a stored workflow is handled by the workflow epics ([ADR-0020](0020-service-catalogue-and-about-json.md)).
- **One `status` that also says enabled** (`draft`, `valid`, `enabled`): fewer columns, but disabling loses whether the workflow was valid. Rejected: validity and activation are independent.
- **Last write wins instead of `version`**: simpler, but two tabs silently overwrite each other. Rejected.
- **Hard delete**: breaks run history that points to the workflow. Rejected.
- **`403` for another user's workflow**: confirms the id exists. Rejected for `404`.
- **Positions inside each node of `graph`** (an `x` / `y` per node): one object to save, but every node of the shared model carries display data, the validators would have to accept and ignore it, and the engine would receive it. Rejected for a separate `layout`.
- **Positions only in the browser** (local storage): nothing on the server, but a workflow loses its layout on another device. Rejected.

### Example

A trimmed version of the demo workflow in [ADR-0006](0006-mvp-service-split.md#demo-workflow-issue-triage): a new GitHub issue goes to `#bugs` and gets a label if it looks like a bug, and to `#general` otherwise.

```mermaid
flowchart LR
  T["trigger<br/>github.issue_opened"] --> C{"node_1<br/>title or labels contain bug"}
  C -- then --> L["node_2<br/>github.add_label"]
  L --> B["node_3<br/>discord.send_message #bugs"]
  C -- else --> G["node_4<br/>discord.send_message #general"]
```

The stored graph. Every node lists its successor, so following the arrows from `trigger` walks the graph:

```json
{
  "nextNodeId": 5,
  "nodes": {
    "trigger": {
      "kind": "trigger",
      "ref": "github.issue_opened",
      "params": { "repo": "area-team/area" },
      "next": "node_1"
    },
    "node_1": {
      "kind": "condition",
      "ref": null,
      "params": {
        "join": "OR",
        "rules": [
          { "key": "trigger.title", "operator": "contains", "value": "bug" },
          { "key": "trigger.labels", "operator": "contains", "value": "bug" }
        ]
      },
      "then": "node_2",
      "else": "node_4"
    },
    "node_2": {
      "kind": "reaction",
      "ref": "github.add_label",
      "params": { "issue": "{{ trigger.number }}", "label": "bug" },
      "next": "node_3"
    },
    "node_3": {
      "kind": "reaction",
      "ref": "discord.send_message",
      "params": { "channel": "#bugs", "text": "{{ trigger.title }} {{ trigger.url }}" },
      "next": null
    },
    "node_4": {
      "kind": "reaction",
      "ref": "discord.send_message",
      "params": { "channel": "#general", "text": "{{ trigger.title }} {{ trigger.url }}" },
      "next": null
    }
  }
}
```

How to read it:

- The walk starts at `trigger` and follows `next`. At `node_1` it follows `then` when the rules match, `else` otherwise. A `null` ends the run.
- `nextNodeId` is `5`: the next node created is `node_5`, even if `node_3` is deleted first.
- `{{ trigger.title }}` is valid because `trigger` comes before `node_3` and `github.issue_opened` declares a `title` output. `{{ node_4.id }}` in `node_3` would be refused: `node_4` is not an earlier node on that path.
- Replacing `"else": "node_4"` with `"else": null` is valid: issues that do not look like bugs are ignored.

Examples refused on save:

| Change | Rule broken |
| :-- | :-- |
| `node_3` has `"next": "node_5"` and no `node_5` exists | every successor must be a key of `nodes` |
| `node_4` has `"next": "node_3"` | no merge: `node_3` would have two predecessors |
| `node_3` becomes a second condition inside the `then` branch | at most one condition, never nested |
| `"text": "{{ trigger.assignee_email }}"` and the trigger does not declare it | reference to an undeclared key |

## Security

| Aspect              | Content |
| ------------------- | ------- |
| Attack surface      | A user-supplied JSON graph, with `{{ }}` templates and rule values, reaches the validators and later the engine. |
| What we get         | Strict Zod schemas reject unknown fields and wrong types; substitution replaces data only (the only function is `str`) and rules are a closed list of operators, so user input is never evaluated as code. A `404` on other users' workflows hides what exists. |
| What we must do     | Check ownership before every read and write of a workflow; bound the size of `graph` and the number of nodes and rules; run the validators again on enable, and on the server whatever the client already checked. |
| Residual risks      | A valid graph can still target a resource the user may not touch in a third-party service; that is the connector's authorisation, not the graph's. Values from a trigger inserted in a reaction's parameters are untrusted data for the connector. |
| Related features    | SEC-AUTH |

## Consequences

- The Builder, `core` and the engine share one model and one set of validators.
- Merges and cycles are expressible in the JSON, so the validator must keep rejecting them; opening them later is a validator change, not a new format.
- `nextNodeId` lives in the graph JSON, so every writer must keep it in step; the validator checks that it is above every existing id.
- A condition has `ref: null`, so code that reads `ref` must handle that kind first.
- Removing a catalogue node later makes the workflows that use it invalid on the next validation ([ADR-0020](0020-service-catalogue-and-about-json.md)).

## Confirmation

- [ ] The example graph passes the validators in `packages/contracts`, and each refused example above fails with the rule listed.
- [ ] A draft with a dangling `next` saves as `draft`; enabling it, or saving it while enabled, is refused with `422`.
- [ ] A `PUT` with a stale `version` answers `409`; another user's workflow answers `404`.
