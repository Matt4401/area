# Accessibility report

The target is **WCAG 2.2 level AA** on the web client ([ADR-0003](adr/0003-frontend-framework.md), [ADR-0015](adr/0015-material-3-design-system-on-reka-ui.md)). This report records what was checked, how, and what is still open. Add a section for each screen as it ships.

## How we check

| Check | Tool | Where it runs |
|---|---|---|
| Automated rules, every page state the tests reach | `vitest-axe` (axe-core) in jsdom | Every pull request (`pnpm test`) |
| Automated rules with real layout and colour contrast | axe-core 4.14 in headless Chrome, tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` | By hand, before a screen's issue closes |
| Colour contrast of the design tokens, light and dark | Contrast test in `packages/design-tokens` | Every pull request |
| Components in isolation | `vitest-axe` on `packages/ui` | Every pull request |
| Keyboard-only use | Component tests that use only the keyboard | Every pull request |

jsdom has no layout, so the jsdom axe runs turn off `color-contrast`. Contrast is checked on the tokens and in the browser runs.

## Builder

Checked on 2026-12-15, issue [#254](https://github.com/Matt4401/area/issues/254).

### Automated audit in a browser

The built app ran against a stub API with a workflow made of a trigger, a condition with two rules, and three REActions. axe ran in seven states, in French, in dark and light themes, at 1280 × 800:

| State | Dark | Light |
|---|---|---|
| Canvas | 0 violations | 0 violations |
| Parameter panel of a REAction | 0 | 0 |
| Step picker ("Add a step") | 0 | 0 |
| Keyboard shortcuts dialog | 0 | 0 |
| Condition panel | 0 | 0 |
| Wires dialog (`L`) | 0 | 0 |
| Insert data dialog | 0 | 0 |

**Found and fixed**: the step picker's choices were named by their label alone, while the button also shows a description (`label-content-name-mismatch`, WCAG 2.5.3 Label in Name, serious). Each choice is now named by all its text, label then description.

### In the test suite

`builder.spec.ts` runs axe on the Builder after building a whole workflow from the keyboard, and after inserting data into a field. Both report no violation.

### Keyboard and screen readers

- Every action has a keyboard path; the list is in the Builder's shortcuts dialog and in [the Builder page](builder.md#keyboard-model).
- Building a workflow with a trigger, four REActions and a two-branch condition with the keyboard alone is a test.
- Closing a panel or a dialog puts focus back on the step it came from; removing a step puts focus on the step before.
- Steps and wires have names; actions are announced in a polite live region.
- Refusals by the structural guard are `role="alert"`, in the toast or inside the wires dialog.

### Not checked yet

- A real screen reader (NVDA, VoiceOver, TalkBack in Chrome) going through the Builder.
- Zoom to 400 % and reflow at 320 px wide, where panels become bottom sheets.
- The browser audit in English: our headless browser kept the French interface. The English interface is covered by the jsdom axe runs.
- Dragging with a pointer other than a mouse; the keyboard alternative (Alt + arrows) is tested.
