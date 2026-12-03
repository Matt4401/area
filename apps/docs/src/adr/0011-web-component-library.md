---
status: proposed
date: 2026-12-03
decision-makers: AREA team (4 members)
supersedes: —
superseded-by: —
---

# ADR-0011: Web component library

> **Decision:** the web client builds its UI on **Reka UI** (headless, unstyled Vue components), styled by us. **Ark UI** is the documented fallback.
> **Why:** a headless library gives us the accessible behaviour of the hard widgets (combobox, dialog, menus, toast) without a look, runtime styles or built-in strings that would fight our design, our CSP and `vue-i18n`. Among headless libraries, Reka UI is the most Vue-native and has the largest Vue ecosystem.

## Context

[ADR-0003](0003-frontend-framework.md) chose Vue 3 + Vite for the web client but did not decide how its UI components are built. The Builder canvas is `@xyflow/vue`, and its nodes are our own components whatever we pick here. This ADR covers **everything around the canvas**: forms, dialogs, menus, lists and notifications.

Requirements from the subject and earlier ADRs that weigh on the choice:

- **WCAG AA** on the web client, with a committed accessibility audit report.
- **At least two languages** on the whole main flow, through `vue-i18n` ([ADR-0003](0003-frontend-framework.md)).
- **No hard-coded catalogue**: Action and REAction forms are generated from `about.json`, so we need one field component per parameter type (text, select, multi-select / tags, switch, number, maybe date).
- **Data mapping**: the user inserts `{{ trigger.subject }}` into a reaction field, picked from the keys declared by earlier nodes. This is a combobox, the hardest common widget to make accessible.
- **Strict CSP**: [ADR-0003](0003-frontend-framework.md) serves the client as static files with `script-src 'self'` and no `unsafe-inline`. A library that injects `<style>` tags at runtime would need `style-src 'unsafe-inline'` or a per-request nonce, which a static container does not produce easily.
- **XSS rules**: `v-html` is forbidden; components must render data as text.
- **Target customer**: SMEs including non-technical business teams ([ADR-0009](0009-target-customer.md)). The UI should look like a product, not a generic admin panel.

## Decision drivers

1. **Accessible widgets covered**: the library provides the widgets we need (combobox, dialog, menu, select, tabs, switch, checkbox, tags input, number field, toast, tooltip) with WAI-ARIA patterns and keyboard support.
2. **Maintenance and stability**: active releases, no forced rewrite during the project.
3. **Vue-native developer experience**: idiomatic Vue API (slots, `v-model`), Vue documentation and examples.
4. **CSP**: no runtime style or script injection.
5. **i18n**: little or no built-in text, locale and direction configurable.
6. **Ecosystem**: Vue examples and higher-level kits we can learn from.
7. **Bundle size**: tree-shakeable, small.

## Options compared

### First question: which kind of library

| | No library (native HTML + our CSS) | **Headless** (Reka UI, Ark UI, Headless UI) | Copy-in (shadcn-vue: Reka UI + Tailwind, code in repo) | Styled kit (Vuetify, PrimeVue, Naive UI, Element Plus) |
| :-- | :-- | :-- | :-- | :-- |
| WCAG AA | 🔴 Every widget is ours to get right and audit | 🟢 ARIA and keyboard handling come built in | 🟢 Same as headless | 🟡 Varies a lot from kit to kit |
| Combobox for key paths | 🔴 Hard, most likely audit failure | 🟢 Provided | 🟢 Provided | 🟢 Provided |
| Time to first screens | 🔴 Slowest | 🟡 Medium: styling is ours | 🟢 Fast | 🟢 Fastest |
| Visual identity | 🟢 Ours | 🟢 Ours | 🟡 Recognisable default look | 🔴 Material / admin look unless heavily reworked |
| CSP / static SPA | 🟢 Plain CSS files | 🟢 No runtime styles | 🟢 Static Tailwind output | 🔴 Naive UI and PrimeVue styled mode inject styles at runtime; 🟡 Vuetify's theme does too, with a nonce option |
| i18n | 🟢 Only our strings | 🟢 Almost no built-in text | 🟢 Code is ours | 🟡 Library locale to configure next to `vue-i18n` |
| Lock-in | 🟢 None | 🟢 Low | 🟢 None after copy, manual upgrades | 🔴 High (Vuetify 2 → 3 forced rewrites) |

**Headless wins this first round.** No library fails on the combobox and on the audit workload for a 4-person team. Styled kits fail on CSP, lock-in and look. Copy-in (shadcn-vue) is Reka UI plus a styling choice, so it is covered by the second round; the styling approach is out of scope here (see [Decision](#decision)).

### Second question: which headless library

Versions are the latest found in December 2026 and must be confirmed on npm when the PoC starts.

| | **Reka UI** | Ark UI | Headless UI | PrimeVue (unstyled mode) |
| :-- | :-- | :-- | :-- | :-- |
| What it is | Vue port of Radix Primitives (formerly Radix Vue) | Zag.js state machines, by the Chakra team; React, Solid, Vue, Svelte | Tailwind Labs' headless set | Styled kit with its theme switched off, styled through pass-through (`pt`) props |
| Licence | MIT | MIT | MIT | MIT |
| Activity | v2.11 (Oct 2026); v3 in alpha | `@ark-ui/vue` 5.39 (Sep 2026) | Unclear; the Vue port lags React | v4.5 |
| Components | 40+, incl. Combobox, Autocomplete, TagsInput, NumberField, Toast, date/time fields | 45+, incl. Combobox, TagsInput, Toast, date picker | ~10: Combobox, Dialog, Disclosure, Listbox, Menu, Popover, RadioGroup, Switch, Tabs, Transition | 90+, incl. DataTable |
| Missing for us | Nothing significant | Nothing significant | Toast, tooltip, checkbox, tags input, number field, date picker | Nothing |
| Vue DX | Vue-first: slots, `v-model`, `asChild` | One API across four frameworks; Vue is one adapter | Vue-first | Vue-first, but `pt` objects get verbose |
| i18n / RTL | `ConfigProvider` (`dir`, locale); dates via `@internationalized/date` | `LocaleProvider` | Almost no text | Own built-in strings to keep in sync with `vue-i18n` |
| CSP | No runtime styles | No runtime styles | No runtime styles | No theme CSS when unstyled, to verify |
| Ecosystem | Base of shadcn-vue and Nuxt UI: many Vue examples | Park UI (Panda CSS); examples mostly React | Tailwind UI examples | Volt (Tailwind), large community |

- **Reka UI**: built for Vue, covers every widget we need, and recently added `Autocomplete`, which is the closest primitive to the key-path picker. Its v3 is in alpha, so a major upgrade may land during the project.
- **Ark UI**: same coverage, very active, all four frameworks released together. Its API is shared across frameworks, so it reads less like Vue, and most examples are React.
- **Headless UI**: too few components. We would hand-roll toast, tooltip, tags input and number field, the work we wanted to avoid. Vue maintenance is uncertain.
- **PrimeVue unstyled**: the widest catalogue, but we would be styling a styled kit backwards, translating its built-in strings, and shipping the heaviest bundle. DataTable is its only real advantage and the run history does not need it.

## Weighted decision matrix

Scores go from 1 (poor) to 5 (best) and follow the tables above. Weights come from the decision drivers: **3** = must-have, **2** = important, **1** = nice to have. **Total = Σ (weight × score)**. The last row recomputes with every weight at 1, to check the result does not depend on the weights we chose.

| Criterion                          | Weight | **Reka UI** | Ark UI | Headless UI | PrimeVue unstyled |
| :--------------------------------- | :----: | :---------: | :----: | :---------: | :---------------: |
| 1. Accessible widgets covered      | 3      | **5**       | 5      | 2           | 5                 |
| 2. Maintenance and stability       | 3      | **4**       | 5      | 2           | 4                 |
| 3. Vue-native DX                   | 2      | **5**       | 3      | 4           | 3                 |
| 4. CSP (no runtime styles)         | 2      | **5**       | 5      | 5           | 3                 |
| 5. i18n                            | 2      | **4**       | 4      | 4           | 3                 |
| 6. Ecosystem                       | 1      | **5**       | 3      | 3           | 4                 |
| 7. Bundle size                     | 1      | **4**       | 4      | 5           | 2                 |
| **Weighted total** (max 70)        |        | **64**      | 61     | 46          | 51                |
| Equal weights (max 35)             |        | **32**      | 29     | 25          | 24                |

Score notes:

- **Maintenance**: Ark UI gets 5 (frequent synchronised releases, no pending major). Reka UI gets 4 because v3 is in alpha. Headless UI gets 2 for the uncertain Vue release cadence.
- **Vue-native DX**: Reka UI and Headless UI are written for Vue. Ark UI and PrimeVue unstyled are usable but more verbose (shared cross-framework API, `pt` objects).
- **CSP**: PrimeVue gets 3 until its unstyled mode is shown to inject nothing under our CSP.
- **i18n**: no library gets 5; all need at least locale or direction wiring. PrimeVue gets 3 for its own built-in strings.

**Limit of this result**: Reka UI leads Ark UI by 3 points, and the gap comes only from Vue DX and ecosystem. Ark UI scores higher on maintenance. The choice holds only if the PoC in [Confirmation](#confirmation) passes; if the key-path picker is clearly easier with Ark UI's Combobox, we switch.

## Decision

| Topic | Rule |
| ----- | ---- |
| Library | `reka-ui`, pinned to `^2`. The move to v3 is a separate, later decision. |
| Where it is used | Forms, dialogs, menus, selects, tabs, toasts, tooltips, and the key-path picker. Builder nodes stay plain Vue components inside `@xyflow/vue`. |
| Wrapping | Components import Reka UI only through our own wrappers in the web app (e.g. `AppDialog`, `AppCombobox`). Pages never import `reka-ui` directly, so a switch to Ark UI touches the wrappers only. |
| Catalogue forms | One wrapper per `about.json` parameter type. Adding a parameter type means adding one wrapper. |
| Text | Every visible string, including `aria-label`s and toast messages, goes through `vue-i18n`. `ConfigProvider` receives the current locale and direction. |
| Styling | Out of scope. Reka UI ships no CSS, so any approach that produces static CSS files fits (scoped CSS with CSS variables, or Tailwind via shadcn-vue). Runtime CSS-in-JS is excluded by the CSP. |
| Key-path picker | Built from Reka UI primitives (`Popover` + `Listbox` or `Autocomplete`), with caret handling written by us. No library offers an inline "insert token at cursor" component. |

## Security

| Aspect              | Content |
| ------------------- | ------- |
| Attack surface      | One more third-party dependency rendering in the user's session. Every component that displays third-party data (run outputs, node results, connector descriptions) is an XSS sink if it renders HTML. |
| What we get         | Reka UI renders through Vue templates and slots: content is escaped like any interpolation, with no `innerHTML`. No runtime `<style>` or `<script>` injection, so the strict CSP from [ADR-0003](0003-frontend-framework.md) needs no `unsafe-inline` and no nonce. |
| What we must do     | Keep the `vue/no-v-html` lint rule at `error` for our wrappers too. Pass only text (never markup) into slots that show third-party data. Pin the version and let dependency scanning cover the package. |
| Residual risks      | A vulnerability inside Reka UI or its dependencies (e.g. Floating UI) until patched; mitigated by the CSP and SEC-DEPS. Accessibility bugs in the library itself, which we can only report and work around. |
| Related features    | SEC-DEPS, SEC-AUTH (CSP, session cookies). |

## Consequences

**Good**

- The accessible behaviour of the hard widgets (focus trap, combobox, menus, live regions) comes from a maintained library, so the audit focuses on our pages, not on re-proving each widget.
- No runtime styles: the CSP stays strict and the client stays a plain static bundle.
- The look is ours, which matters for non-technical SME users and for the demo.
- Wrappers isolate the library, so Ark UI stays a realistic fallback.

**Bad**

- All styling is ours to write and keep consistent, which costs more than a styled kit.
- The key-path picker is still partly custom (caret handling, insertion).
- Reka UI v3 is coming; staying on v2 means a future upgrade, moving early means alpha software.
- Like [ADR-0003](0003-frontend-framework.md), the choice rests on desk research, not yet on a team vote or a spike. The PoC below must be done before acceptance.

## Confirmation

The decision holds only if all of these pass in the front-end PoC. Otherwise, rerun the same checks with Ark UI.

- [ ] **Key-path picker**: insert `{{ trigger.subject }}` in the middle of existing text with the keyboard only; a screen reader announces each option and the result.
- [ ] **Catalogue form**: a form generated from `about.json` with text, select, tags and switch fields passes axe with no WCAG AA violation, in both languages.
- [ ] **i18n**: switching language updates every label, `aria-label` and toast; no untranslated string.
- [ ] **CSP**: a page with a dialog, the combobox and a toast runs under the production CSP with zero violations in the console.
- [ ] **XSS**: a run output of `<img src=x onerror=alert(1)>` shown in a toast and in a combobox option is rendered as text.
- [ ] **Wrapping**: no file outside the wrappers imports `reka-ui` (checked by a lint rule).

## Related

- [ADR-0003: Web front-end framework](0003-frontend-framework.md), [ADR-0009: Target customer](0009-target-customer.md).
- Libraries: [Reka UI](https://reka-ui.com/docs/overview/introduction), [Ark UI](https://ark-ui.com/docs/vue/overview/introduction), [Headless UI](https://headlessui.com/), [PrimeVue unstyled mode](https://primevue.org/theming/unstyled).
- Next ADRs: web styling approach, accessibility audit tooling.
