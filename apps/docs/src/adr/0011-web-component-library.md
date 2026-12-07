---
status: superseded
date: 2026-12-03
decision-makers: AREA team (4 members)
supersedes: —
superseded-by: ADR-0015
---

# ADR-0011: Web component library

> **Superseded by [ADR-0015](0015-material-3-design-system-on-reka-ui.md):** shadcn-vue is dropped in favour of Material 3 components built directly on Reka UI. Kept for the comparison of library kinds below.

> **Decision:** the web client uses **shadcn-vue** components (built on the headless **Reka UI**, styled with Tailwind CSS v4), copied into the repo and **restyled with our own design tokens**. **Ark UI** is the documented fallback for behaviour.
> **Why:** Reka UI gives us the accessible behaviour of the hard widgets (combobox, dialog, menus, toast) without runtime styles or built-in strings that would fight our CSP and `vue-i18n`. shadcn-vue saves us writing the styling from scratch, and because its code lives in our repo we can give it our own look.

## Context

[ADR-0003](0003-frontend-framework.md) chose Vue 3 + Vite for the web client but did not decide how its UI components are built. The Builder canvas is `@xyflow/vue`, and its nodes are our own components whatever we pick here. This ADR covers **everything around the canvas**: forms, dialogs, menus, lists and notifications.

Requirements from the subject and earlier ADRs that weigh on the choice:

- **WCAG AA** on the web client, with a committed accessibility audit report.
- **At least two languages** on the whole main flow, through `vue-i18n` ([ADR-0003](0003-frontend-framework.md)).
- **No hard-coded catalogue**: Action and REAction forms are generated from `about.json`, so we need one field component per parameter type (text, select, multi-select / tags, switch, number, maybe date).
- **Data mapping**: the user inserts `{{ trigger.subject }}` into a reaction field, picked from the keys declared by earlier nodes. This is a combobox, the hardest common widget to make accessible.
- **Strict CSP**: [ADR-0003](0003-frontend-framework.md) serves the client as static files with `script-src 'self'` and no `unsafe-inline`. A library that injects `<style>` tags at runtime would need `style-src 'unsafe-inline'` or a per-request nonce, which a static container does not produce easily.
- **XSS rules**: `v-html` is forbidden; components must render data as text.
- **Target customer**: SMEs including non-technical business teams ([ADR-0009](0009-target-customer.md)). The UI should look like our product, not a generic admin panel or a stock template.

## Decision drivers

1. **Accessible widgets covered**: the library provides the widgets we need (combobox, dialog, menu, select, tabs, switch, checkbox, tags input, number field, toast, tooltip) with WAI-ARIA patterns and keyboard support.
2. **Maintenance and stability**: active releases, no forced rewrite during the project.
3. **Vue-native developer experience**: idiomatic Vue API (slots, `v-model`), Vue documentation and examples.
4. **CSP**: no runtime style or script injection.
5. **i18n**: little or no built-in text, locale and direction configurable.
6. **Styling effort**: how much work it takes to reach our own look on every component.
7. **Ecosystem**: Vue examples and higher-level kits we can learn from.
8. **Bundle size**: tree-shakeable, small.

## Options compared

### First question: which kind of library

| | No library (native HTML + our CSS) | **Headless** (Reka UI, Ark UI, Headless UI) | **Copy-in** (shadcn-vue: Reka UI + Tailwind, code in repo) | CSS-only kit (daisyUI) | Styled kit (Vuetify, PrimeVue, Naive UI, Element Plus) |
| :-- | :-- | :-- | :-- | :-- | :-- |
| WCAG AA | 🔴 Every widget is ours to get right and audit | 🟢 ARIA and keyboard handling come built in | 🟢 Same as headless | 🔴 Classes only: keyboard and ARIA behaviour are ours | 🟡 Varies a lot from kit to kit |
| Combobox for key paths | 🔴 Hard, most likely audit failure | 🟢 Provided | 🟢 Provided | 🔴 Not provided | 🟢 Provided |
| Time to first screens | 🔴 Slowest | 🟡 Medium: styling is ours | 🟢 Fast | 🟢 Fast for static parts, slow for interactive widgets | 🟢 Fastest |
| Visual identity | 🟢 Ours | 🟢 Ours | 🟢 Ours once restyled; 🟡 recognisable default look if left as is | 🟡 Themeable, but a recognisable daisyUI look | 🔴 Material / admin look unless heavily reworked |
| CSP / static SPA | 🟢 Plain CSS files | 🟢 No runtime styles | 🟢 Static Tailwind output | 🟢 Static Tailwind output | 🔴 Naive UI and PrimeVue styled mode inject styles at runtime; 🟡 Vuetify's theme does too, with a nonce option |
| i18n | 🟢 Only our strings | 🟢 Almost no built-in text | 🟢 Code is ours | 🟢 No text at all | 🟡 Library locale to configure next to `vue-i18n` |
| Lock-in | 🟢 None | 🟢 Low | 🟢 None after copy, manual upgrades | 🟢 Low (class names) | 🔴 High (Vuetify 2 → 3 forced rewrites) |

**Headless behaviour is required.** No library and daisyUI both leave the combobox, focus management and keyboard patterns to us, which is the audit risk we want to avoid. Styled kits fail on CSP, lock-in and look. That leaves the headless libraries and shadcn-vue, which is Reka UI plus copied, Tailwind-styled components.

### Second question: which library

Versions are the latest found in December 2026 and must be confirmed on npm when the PoC starts.

| | Reka UI | Ark UI | Headless UI | PrimeVue (unstyled mode) | **shadcn-vue** | daisyUI |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| What it is | Vue port of Radix Primitives (formerly Radix Vue), headless | Zag.js state machines, by the Chakra team; React, Solid, Vue, Svelte | Tailwind Labs' headless set | Styled kit with its theme switched off, styled through pass-through (`pt`) props | Vue port of shadcn/ui: a CLI copies Reka UI components styled with Tailwind v4 into our repo | Tailwind CSS plugin: component **classes** (`btn`, `modal`, `dropdown`), no JavaScript |
| Licence | MIT | MIT | MIT | MIT | MIT | MIT |
| Activity | v2.11 (Oct 2026); v3 in alpha | `@ark-ui/vue` 5.39 (Sep 2026) | Unclear; the Vue port lags React | v4.5 | Active community port; CLI 2.x, installs Reka UI v2 and Tailwind v4 | v5.8 (Nov 2026), Tailwind v4, zero dependencies |
| Behaviour (keyboard, ARIA) | Provided | Provided | Provided | Provided | Provided by Reka UI | None: CSS tricks (focus-based dropdowns, radio-input tabs) that do not implement WAI-ARIA keyboard patterns |
| Missing for us | Nothing significant | Nothing significant | Toast, tooltip, checkbox, tags input, number field, date picker | Nothing | Nothing significant | Combobox, menus, toast live regions, focus trap logic |
| Styling | All ours | All ours | All ours | All ours, through `pt` objects | Styled code in our repo, themed by CSS variables we own | Themed by CSS variables |
| Vue DX | Vue-first: slots, `v-model`, `asChild` | One API across four frameworks | Vue-first | Vue-first, verbose `pt` objects | Plain `.vue` files in our repo, on Reka UI | Framework-agnostic classes; behaviour written in Vue by us |
| i18n / RTL | `ConfigProvider` (`dir`, locale) | `LocaleProvider` | Almost no text | Own built-in strings to keep in sync with `vue-i18n` | Same as Reka UI; any text in copied code is ours to translate | No text |
| CSP | No runtime styles | No runtime styles | No runtime styles | No theme CSS when unstyled, to verify | Static Tailwind CSS | Static Tailwind CSS |
| Ecosystem | Base of shadcn-vue and Nuxt UI | Park UI; examples mostly React | Tailwind UI examples | Volt (Tailwind), large community | Largest Vue example set (blocks, charts, forms) | Large theme and example set, framework-agnostic |

- **Reka UI**: covers every widget we need and recently added `Autocomplete`, the closest primitive to the key-path picker. v3 is in alpha, so a major upgrade may land during the project. Alone, every style is ours to write.
- **Ark UI**: same coverage, very active. Its API is shared across frameworks, so it reads less like Vue, and most examples are React.
- **Headless UI**: too few components; we would hand-roll toast, tooltip, tags input and number field. Vue maintenance is uncertain.
- **PrimeVue unstyled**: the widest catalogue, but we would style a styled kit backwards, translate its built-in strings, and ship the heaviest bundle.
- **shadcn-vue**: Reka UI's behaviour plus a full set of styled, accessible components whose code we own. The default look is widely recognised, so it only fits our needs if we restyle it. Its maintenance depends on a community port and on Reka UI.
- **daisyUI**: good theming and the smallest output, but it only styles. Every interactive widget would need its keyboard and ARIA behaviour written by us, and its CSS-only dropdowns and tabs do not follow the WAI-ARIA patterns. Layering it on Reka UI would mean two styling systems with overlapping class names.

### Weighted decision matrix

Scores go from 1 (poor) to 5 (best). Weights come from the decision drivers: **3** = must-have, **2** = important, **1** = nice to have. **Total = Σ (weight × score)**. The last row recomputes with every weight at 1, to check the result does not depend on the weights we chose.

Scoring rubric:

| Criterion                     | Weight | 1 means                                           | 3 means                                            | 5 means                                                                                                                                        |
| :---------------------------- | :----: | :------------------------------------------------ | :------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Accessible widgets covered | 3      | No behaviour provided: ARIA and keyboard are ours | Most widgets, a few to hand-roll                   | All widgets we need with WAI-ARIA patterns (combobox, dialog, menus, select, tabs, switch, checkbox, tags input, number field, toast, tooltip) |
| 2. Maintenance and stability  | 3      | Uncertain release cadence for Vue                 | Active but a major is pending, or a community port | Frequent releases, no pending major                                                                                                            |
| 3. Vue-native DX              | 2      | Another framework's API                           | Multi-framework API or verbose pass-through props  | Slots, `v-model`, idiomatic Vue                                                                                                                |
| 4. CSP (no runtime styles)    | 2      | Injects styles at runtime                         | No theme CSS when unstyled, to verify              | No runtime styles                                                                                                                              |
| 5. i18n                       | 2      | Built-in strings that clash with `vue-i18n`       | Own locale strings to keep in sync                 | No text, or locale and direction configurable                                                                                                  |
| 6. Styling effort             | 2      | Every component styled from nothing               | Partly styled                                      | Fully styled and themed by variables                                                                                                           |
| 7. Ecosystem                  | 1      | Few Vue examples                                  | Examples mostly for other frameworks               | Largest Vue example set (blocks, charts, forms)                                                                                                |
| 8. Bundle size                | 1      | Heaviest bundle                                   | Moderate bundle                                    | Smallest output or CSS only                                                                                                                    |

| Criterion                     | Weight | Reka UI | Ark UI | Headless UI | PrimeVue unstyled | **shadcn-vue** | daisyUI |
| :---------------------------- | :----: | :-----: | :----: | :---------: | :---------------: | :------------: | :-----: |
| 1. Accessible widgets covered | 3      | 5       | 5      | 2           | 5                 | **5**          | 2       |
| 2. Maintenance and stability  | 3      | 4       | 5      | 2           | 4                 | **4**          | 5       |
| 3. Vue-native DX              | 2      | 5       | 3      | 4           | 3                 | **5**          | 3       |
| 4. CSP (no runtime styles)    | 2      | 5       | 5      | 5           | 3                 | **5**          | 5       |
| 5. i18n                       | 2      | 4       | 4      | 4           | 3                 | **4**          | 5       |
| 6. Styling effort             | 2      | 2       | 2      | 2           | 2                 | **4**          | 4       |
| 7. Ecosystem                  | 1      | 5       | 3      | 3           | 4                 | **5**          | 4       |
| 8. Bundle size                | 1      | 4       | 4      | 5           | 2                 | **4**          | 5       |
| **Weighted total** (max 80)   |        | 68      | 65     | 50          | 55                | **72**         | 64      |
| Equal weights (max 40)        |        | 34      | 31     | 27          | 26                | **36**         | 33      |

Score notes:

- **Accessible widgets**: shadcn-vue inherits Reka UI's behaviour (5). daisyUI provides no behaviour, only classes (2).
- **Maintenance**: Ark UI and daisyUI get 5 (frequent releases, no pending major). Reka UI gets 4 because v3 is in alpha. shadcn-vue gets 4: it is a community port that follows Reka UI, but copied code never breaks on its own. Headless UI gets 2 for the uncertain Vue release cadence.
- **Styling effort**: headless libraries get 2, since every component's look is ours to write. shadcn-vue and daisyUI get 4: styling comes ready and is reshaped through CSS variables, plus edits for anything the variables do not reach.
- **i18n**: daisyUI gets 5 because it has no text. The others need locale or direction wiring.
- **Vue-native DX**: Ark UI shares one API across four frameworks and PrimeVue needs verbose pass-through (`pt`) objects, so both score 3.
- **CSP**: PrimeVue unstyled scores 3 because the absence of theme CSS is still to verify; the others emit no runtime styles.
- **Ecosystem**: Reka UI and shadcn-vue have the largest Vue example set (5); Ark UI and Headless UI have examples mostly for React (3).
- **Bundle size**: PrimeVue is the heaviest (2); Headless UI and daisyUI are the smallest (5).
- **Lead over daisyUI**: it comes from accessibility, the must-have criterion.

**Limit of this result**: shadcn-vue leads Reka UI by 4 points, only on styling effort, since it _is_ Reka UI underneath; without that criterion they tie at 64. No single weight change from 3 to 1 on any criterion makes another option win (at weight 1 for styling effort shadcn-vue still leads by 2), and equal weights agree (36 to 34). The choice holds only if the PoC in [Confirmation](#confirmation) passes; if Reka UI fails it, the fallback is Ark UI with our own styling.

## Decision

| Topic | Rule |
| ----- | ---- |
| Library | `shadcn-vue` CLI, which installs `reka-ui` (pinned to `^2`) and Tailwind CSS v4 through `@tailwindcss/vite`. The move to Reka UI v3 is a separate, later decision. |
| Where components live | The CLI copies components into `src/components/ui/` of the web app. That folder is **our code**: reviewed in PRs, linted, tested. Only that folder imports `reka-ui`; pages import from `src/components/ui/`, so a switch to Ark UI touches that folder only. |
| Our style | The design tokens (colours, radius, typography, spacing, focus ring) are CSS variables we define in one theme file. The shadcn-vue default theme is replaced, not extended. Component code is edited where tokens are not enough. |
| Updates | Components are added with the CLI and then owned by us. An upstream fix is pulled by re-running the CLI on that component and reviewing the diff, never by overwriting our changes blindly. |
| Where it is used | Forms, dialogs, menus, selects, tabs, toasts, tooltips, and the key-path picker. Builder nodes stay plain Vue components inside `@xyflow/vue`, styled with the same tokens. |
| Catalogue forms | One component per `about.json` parameter type, built on `src/components/ui/`. Adding a parameter type means adding one component. |
| Text | Every visible string, including `aria-label`s, `sr-only` text and toast messages, goes through `vue-i18n`. Hard-coded English in copied components is replaced when the component is added. `ConfigProvider` receives the current locale and direction. |
| Key-path picker | Built from Reka UI primitives (`Popover` + `Listbox` or `Autocomplete`), with caret handling written by us. No library offers an inline "insert token at cursor" component. |
| Rejected as a layer | daisyUI is not added on top: two class vocabularies for one UI. |

## Security

| Aspect              | Content |
| ------------------- | ------- |
| Attack surface      | Reka UI as a runtime dependency rendering in the user's session. Copied component code we now own. The shadcn-vue CLI fetches component code from its registry at **development time only**; nothing is fetched at runtime. Every component that displays third-party data (run outputs, node results, connector descriptions) is an XSS sink if it renders HTML. |
| What we get         | Reka UI and the copied components render through Vue templates and slots: content is escaped like any interpolation, with no `innerHTML`. Tailwind produces a static CSS file at build time: no runtime `<style>` or `<script>` injection, so the strict CSP from [ADR-0003](0003-frontend-framework.md) needs no `unsafe-inline` and no nonce. |
| What we must do     | Review CLI-generated code like any other PR, including what it adds to `package.json`. Keep `vue/no-v-html` at `error` for `src/components/ui/` too. Pass only text (never markup) into slots that show third-party data. Pin versions and let dependency scanning cover `reka-ui` and its dependencies. |
| Residual risks      | A vulnerability inside Reka UI or its dependencies (e.g. Floating UI) until patched; mitigated by the CSP and SEC-DEPS. A compromised registry could serve malicious component code to the CLI; mitigated by PR review of every generated file. Accessibility bugs we introduce while restyling (contrast, focus ring). |
| Related features    | SEC-DEPS, SEC-AUTH (CSP, session cookies). |

## Consequences

**Good**

- The accessible behaviour of the hard widgets (focus trap, combobox, menus, live regions) comes from a maintained library, so the audit focuses on our pages and our restyling, not on re-proving each widget.
- Styled components from day one, with our look applied through one theme file.
- No runtime styles: the CSP stays strict and the client stays a plain static bundle.
- The component code is ours: no forced upgrade, and Ark UI stays a realistic fallback because only `src/components/ui/` imports `reka-ui`.

**Bad**

- Adds Tailwind CSS v4 to the web client, a second thing the team has to learn alongside Vue.
- We own the copied code: upstream fixes are not automatic, and our edits must be merged by hand when re-running the CLI.
- Restyling can break contrast or focus visibility; the theme must be checked against WCAG AA, not only the components.
- The key-path picker is still partly custom (caret handling, insertion).
- Reka UI v3 is coming; staying on v2 means a future upgrade, moving early means alpha software.
- Like [ADR-0003](0003-frontend-framework.md), the choice rests on desk research and a team decision, not yet on a spike. The PoC below must be done before acceptance.

## Confirmation

The decision holds only if all of these pass in the front-end PoC. Otherwise, rerun the behaviour checks with Ark UI.

- [ ] **Key-path picker**: insert `{{ trigger.subject }}` in the middle of existing text with the keyboard only; a screen reader announces each option and the result.
- [ ] **Catalogue form**: a form generated from `about.json` with text, select, tags and switch fields passes axe with no WCAG AA violation, in both languages.
- [ ] **Our style**: the theme file replaces every default shadcn-vue token; text and focus ring contrast pass WCAG AA in the restyled components.
- [ ] **i18n**: switching language updates every label, `aria-label`, `sr-only` text and toast; no untranslated string.
- [ ] **CSP**: a page with a dialog, the combobox and a toast runs under the production CSP with zero violations in the console.
- [ ] **XSS**: a run output of `<img src=x onerror=alert(1)>` shown in a toast and in a combobox option is rendered as text.
- [ ] **Boundary**: no file outside `src/components/ui/` imports `reka-ui` (checked by a lint rule).

## Related

- [ADR-0003: Web front-end framework](0003-frontend-framework.md), [ADR-0009: Target customer](0009-target-customer.md).
- Libraries: [shadcn-vue](https://shadcn-vue.com/), [Reka UI](https://reka-ui.com/docs/overview/introduction), [Ark UI](https://ark-ui.com/docs/vue/overview/introduction), [Headless UI](https://headlessui.com/), [PrimeVue unstyled mode](https://primevue.org/theming/unstyled), [daisyUI](https://daisyui.com/).
- Next ADRs: accessibility audit tooling.
