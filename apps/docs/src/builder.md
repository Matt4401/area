# Workflow Builder

The Builder is the web screen where a user puts a workflow together: one trigger (an Action), then REActions, and at most one condition with two branches ([ADR-0022](adr/0022-workflow-model.md)). It is a **canvas**: steps are cards, wires are the `next` / `then` / `else` pointers of the graph, and an add button sits at every open end.

This page explains why it is a canvas, what keeps the canvas from drawing workflows the server would refuse, how it works from the keyboard, and which parts are the library's and which are ours. The stack choice itself is [ADR-0003](adr/0003-frontend-framework.md#builder).

## Why a canvas

Two shapes were on the table.

| | Canvas (`@xyflow/vue`) | List builder (Zapier style) |
|---|---|---|
| Shows branches | Side by side, as the graph is stored | Nested, one branch under the other |
| Can draw a forbidden shape | Yes, so it needs a guard | No, by construction |
| Accessibility | Needs keyboard and screen-reader work | Accessible by default |
| Library | One (MIT), attribution kept | None |
| Demo | The workflow reads like its diagram | Reads like a form |

We chose the canvas. A condition sends the workflow down two paths, and a canvas shows both paths at once: the user sees the workflow the engine will run, not a description of it. The two costs of a canvas were paid with code, both covered by tests:

- **Forbidden shapes**: a structural guard on every edit (below).
- **Accessibility**: a complete keyboard model, named steps and wires, and announcements (below). axe reports no WCAG 2.2 AA violation on the Builder, in a real browser and in the test suite ([accessibility report](accessibility.md)).

The list builder stays the fallback named in ADR-0003, if a later audit finds the canvas cannot meet WCAG AA.

## The structural guard

The canvas lets a user draw anything a graph can hold: two wires into one step, a loop, a condition inside a branch. The subject and ADR-0022 forbid those. Every edit goes through one function before it reaches the store:

```ts
guard(before, after) // → { graph } or { refused: 'merge' | 'cycle' | 'second_condition' | 'trigger_target' }
```

It runs `validateStructure` from `packages/contracts` on the graph after the edit, the same validator `core` runs on save. It refuses the edit only if it **adds** an error the graph did not have, so a new, half-built workflow can still be edited. A refused edit never touches the graph. A toast says why, in the user's language.

Every way to change the graph shares the guard: a wire drawn with the mouse, the wires dialog (`L`), insert, remove, and paste. Unlinking a step is allowed: the steps after it become a draft, drawn apart below the workflow until they are linked again. The server keeps the last word: an enabled workflow refuses an invalid save with `422`, and a draft saves with its errors listed.

## Keyboard model

Every action has a keyboard path. `?`, or the keyboard button in the top bar, lists them all.

| Keys | On a focused step |
|---|---|
| Tab | Move between steps, add buttons and wires |
| ← ↑ → ↓ | Follow the wires: right and down go forward (down takes the else branch), left and up go back |
| Enter | Open its settings; Escape closes them and comes back to the step |
| Shift + Enter | Add it to the selection, or take it out |
| A | Add a step after it (in an empty branch for a condition) |
| L | Change its wires: link or unlink |
| Delete | Remove it |
| Alt + arrows | Move the selected steps on the canvas (Shift: further) |
| Ctrl/Cmd + Z, Ctrl/Cmd + Shift + Z | Undo, redo |
| Ctrl/Cmd + C, Ctrl/Cmd + V | Copy the selected steps, paste them after the focused one |

Steps are named like their card ("Send a message (Discord)") and describe their shortcuts to screen readers. Wires are named by their ends ("Wire from Condition (then) to Add a label (GitHub)"). Each action is announced in a polite live region: added, removed, linked, copied, pasted, undone, tidied up.

A workflow with a trigger, four REActions and a two-branch condition is built from the keyboard alone in a test (`builder.spec.ts`).

## What xyflow gives, what we wrote

`@xyflow/vue` is MIT. We do not buy Vue Flow Pro, the xyflow attribution stays on the canvas, and no Pro Example code is in the repository ([ADR-0003](adr/0003-frontend-framework.md#builder)).

**From xyflow**: drawing nodes and edges, pan and zoom, the background and zoom controls, selection (click, Enter, Shift), dragging, focusable nodes and edges.

**Ours** (`apps/web/src/builder/`):

| Piece | File | What it does |
|---|---|---|
| Graph edits and guard | `graph.ts` | Insert, remove, connect, unlink, change a node, set a parameter; each returns a new graph or a refusal ; also the node pointer helpers the other files share |
| Canvas model and layout | `flow.ts` | Turns the graph into cards, wires and add buttons; places them with `@dagrejs/dagre` (MIT) |
| Undo, redo, autosave | `stores/builder.ts` | Snapshots of graph and layout; typing in one field undoes in one step; saves a second after the last edit, with `version` against lost updates |
| Copy and paste | `clipboard.ts` | New ids, wires kept inside the copy, `{{ node.key }}` references and condition rules moved to the copies |
| Forms | `BuilderPanel.vue`, `ParamField.vue` | One field per parameter, from the connector's manifest: no client change for a new field |
| Data mapping | `MappedTextField.vue`, `mapping.ts` | `{{ }}` references shown as chips, picked from the outputs of earlier steps; broken ones flagged |
| Conditions | `ConditionPanel.vue`, `condition.ts` | Rules (data, test, value) with the tests that fit the data's type, ADR-0022 |
| Keyboard | `shortcuts.ts`, `pages/BuilderPage.vue`, `LinkDialog.vue`, `ShortcutsDialog.vue` | One table of the shortcuts above, read by both the key handler and the help dialog; focus handling, announcements |

## Layout

A workflow opens laid out by dagre, left to right, with each condition's then branch above its else branch and loose steps below. Moved steps keep their place. Positions are saved in the workflow's `layout`, next to the graph, and are never read by the validators or the engine ([ADR-0022](adr/0022-workflow-model.md#storage-and-api)). A new step without a saved place lands next to the step before it. "Tidy up" lays everything out again and can be undone. There is no snap grid and no alignment guides.

## Limits

- Dragging with a real mouse is not covered by tests: jsdom cannot drive d3's drag. The keyboard path to the same result (Alt + arrows) is tested.
- Branches never merge, by ADR-0022, so the canvas never has to draw crossing wires into one step.
- The clipboard lives in the page: it survives opening another workflow, not a reload.
