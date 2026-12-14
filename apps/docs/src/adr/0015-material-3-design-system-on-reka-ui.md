---
status: proposed
date: 2026-12-07
decision-makers: AREA team (4 members)
supersedes: ADR-0011
superseded-by: —
---

# ADR-0015: Material 3 design system on Reka UI

> **Decision:** the web client builds its own **Material 3 Expressive** components on **Reka UI** (headless) in a `packages/ui` workspace package. **shadcn-vue is dropped.** Design tokens are generated from one `packages/design-tokens` package into CSS for the web and a Kotlin theme for the Android app.
> **Why:** web and Android must look like one product, and the team has no designer: Material 3 gives us a complete, contrast-checked palette, type scale and shape scale instead of designs we would have to invent.

## Context

[ADR-0011](0011-web-component-library.md) chose shadcn-vue (Reka UI + Tailwind v4) restyled with our own tokens. It left "our own tokens" undefined, and the team has no designer to define them. Meanwhile the Android client ([ADR-0007](0007-android-client.md)) is Jetpack Compose, whose `material3` library is a native Material 3 implementation.

What ADR-0011 got right stays: headless behaviour from Reka UI, no runtime styles (strict CSP, [ADR-0003](0003-frontend-framework.md)), text through `vue-i18n`, WCAG AA. What changes is the styling layer: shadcn-vue's default look is neutral and its classes would be rewritten almost entirely for Material 3, so it adds a dependency without saving the work it was chosen for.

## Decision drivers

1. **Consistency** between the web client and the Android app.
2. **No designer**: the visual system must come ready-made and be applied by developers.
3. **WCAG AA** on both clients, in light and dark.
4. **CSP, i18n, XSS rules** from ADR-0011 stay unchanged.
5. **Effort** within a four-week MVP.

## Options compared

| Option | Consistency with Compose | No designer | CSP / i18n | Verdict |
| ------ | ------------------------ | ----------- | ---------- | ------- |
| shadcn-vue (ADR-0011) | Low: neutral default look, nearly every class rewritten | Poor: tokens still undefined | Good | Rejected: the styling layer is the part we would throw away |
| Vuetify 3 | High (M3 theme) | Good | Runtime style injection: needs nonce or `unsafe-inline`; Vuetify 2 → 3 rewrite history | Rejected: CSP, lock-in |
| `@material/web` (official web components) | Highest | Good | CSP fine (constructable stylesheets). Shadow DOM complicates `vue-i18n` labels, `label for` and axe | Rejected: README states "maintenance mode pending new maintainers"; v2.5.0 ships no combobox, snackbar, tooltip, date picker or number field (checked 2026-12-07 on the npm package), and the key-path picker is a combobox |
| Reka UI, our own look, no shared tokens | Low | Poor | Good | Rejected: we would invent a design system |
| **Reka UI + Material 3 tokens, own components** | Same tokens, same type and shape scales; components look M3-flavoured, not pixel-identical | Good | Good | **Chosen** |

### Weighted decision matrix

Scores go from 1 (poor) to 5 (best). Weights come from the decision drivers: **3** = must-have, **2** = important, **1** = nice to have. **Total = Σ (weight × score)**. The last row recomputes with every weight at 1, to check the result does not depend on the weights we chose.

| Criterion                              | Weight | shadcn-vue (ADR-0011) | Vuetify 3 | `@material/web` | Reka UI, own look | **Reka UI + M3 tokens** |
| :------------------------------------- | :----: | :-------------------: | :-------: | :-------------: | :---------------: | :---------------------: |
| 1. Consistency with Compose            | 3      | 2                     | 4         | 5               | 1                 | **4**                   |
| 2. Works without a designer            | 3      | 2                     | 5         | 5               | 1                 | **4**                   |
| 3. Accessible widgets (combobox incl.) | 3      | 5                     | 4         | 2               | 5                 | **5**                   |
| 4. Maintenance and stability           | 2      | 4                     | 4         | 2               | 3                 | **3**                   |
| 5. CSP (no runtime styles)             | 2      | 5                     | 2         | 4               | 5                 | **5**                   |
| 6. Vue DX and i18n                     | 2      | 5                     | 3         | 2               | 5                 | **5**                   |
| 7. MVP effort (5 = least work)         | 2      | 4                     | 5         | 3               | 1                 | **2**                   |
| 8. Lock-in and bundle                  | 1      | 4                     | 2         | 3               | 4                 | **4**                   |
| **Weighted total** (max 90)            |        | 67                    | 69        | 61              | 53                | **73**                  |
| Equal weights (max 40)                 |        | 31                    | 29        | 26              | 25                | **32**                  |

Score notes:

- **Consistency**: `@material/web` is Google's own M3, so 5. Vuetify and our tokens both give M3 colours and scales (4). shadcn-vue keeps a neutral look until rewritten (2); Reka UI with an invented look shares nothing with Compose (1).
- **Designer**: Vuetify and `@material/web` ship finished M3 designs (5). Our tokens give the palette and scales but we still compose components (4). shadcn-vue and Reka UI alone leave the visual system to us (2 and 1).
- **Widgets**: `@material/web` 2.5.0 has no combobox, snackbar, tooltip, date picker or number field (2). Vuetify has them, with accessibility quality varying by component (4).
- **Maintenance**: `@material/web` is in maintenance mode (2). Reka UI is scored on the v3 alpha line it was first pinned to (3); since 2026-12-14 we use stable v2 (see [Changelog](#changelog)). shadcn-vue stays on v2 (4).
- **CSP**: Vuetify's theme injects styles at runtime, which needs a nonce or `unsafe-inline` (2); not tested here, taken from ADR-0011. `@material/web` is fine but shadow DOM complicates our tooling (4).
- **Effort**: ours is the most work of the realistic options (2); only Reka UI with an invented look is worse (1).

**Limit of this result**: the lead over Vuetify is 4 points and rests on two criteria, CSP and lock-in. Raise the effort weight to 3 and lower the CSP weight to 1 and Vuetify wins, 72 to 70. The decision therefore holds only if a nonce-based Vuetify setup is not workable for our static container (ADR-0003). Confirm that in the first item of [Confirmation](#confirmation); if it is workable, revisit this ADR.

## Decision

| Topic | Rule |
| ----- | ---- |
| Behaviour | `reka-ui` **stable v2.x**, exact-pinned with the lockfile and upgraded deliberately. v3 is adopted once stable, through the wrappers in `packages/ui`, which isolate its API. Ark UI stays the escape hatch for a widget Reka UI lacks. |
| shadcn-vue | Not a dependency, no `components.json`. Its source may be read as a reference for composing Reka primitives. |
| Fidelity | Share **Material 3 Expressive tokens**, the flavour the Android client uses: colour roles (`--md-sys-color-*`), type scale (emphasized styles included), Expressive shape scale and motion springs. Components are ours. State layers and elevation are matched when cheap, never required to be identical to Compose. |
| Motion | The tokens generator turns the M3 Expressive springs (spatial and effects, fast/default/slow) into CSS `linear()` easings plus durations. No motion library and no inline styles (CSP). Every transition honours `prefers-reduced-motion`. |
| Tokens source | New `packages/design-tokens`: seed colour plus scales. A script (Material Color Utilities) generates `tokens.css`, exposed to Tailwind v4 through `@theme`, and a Kotlin colour/theme file for `apps/mobile`. Generated files are committed; **CI fails if they are stale**. |
| Seed colour | Placeholder now: `#E86925`, the orange of the fox logo. The team picks the final one at MVP (#212). Changing it is one edit plus regenerate. |
| Themes | Light and dark on both clients, following the system setting. No manual switch. |
| Contrast check | A test in `design-tokens` fails when a listed role pair (e.g. `onPrimary` on `primary`, `onSurface` on `surface`) is below WCAG AA (4.5:1 text, 3:1 UI), in light and dark. |
| Material You (Android) | Allowed, **on by default**, with a user toggle to return to the brand palette. The accessibility audit covers the brand palette only: wallpaper palettes vary per device and are reported as unaudited. |
| `packages/ui` | Workspace package **built to `dist`** with types; own tests with **`vitest-axe`** on every component, and **Histoire** stories in light/dark and French/English for visual review. `apps/web` imports only from it; only it imports `reka-ui`, enforced by a lint rule (as in ADR-0011). The Docker build gains a stage, after contracts and design-tokens. |
| Fonts | Roboto (Flex where variable), self-hosted through fontsource. No third-party font host. |
| Icons | Material Symbols as SVG subsets imported per icon. No icon font. |
| No drift | A lint rule fails on raw colour values and non-token Tailwind colour classes in `apps/web` and `packages/ui`. |
| Phasing | **MVP:** `design-tokens`, `packages/ui` with Button, TextField, Select, Switch, Checkbox, Combobox (key-path picker) and Dialog. Menu, Tabs, Tooltip, Snackbar and Progress are added when a screen needs them. |
| Text | Unchanged from ADR-0011: every visible string, `aria-label` and `sr-only` text goes through `vue-i18n`. |

## Security

| Aspect              | Content |
| ------------------- | ------- |
| Attack surface      | `reka-ui` as a runtime dependency rendering in the user's session. One more generated-code path (tokens script). No new network call at runtime; fonts and icons are self-hosted. Components showing third-party data (run outputs, node results) are XSS sinks if they render HTML. |
| What we get         | Vue templates and slots escape content; no `innerHTML`. Static Tailwind CSS built at build time: no runtime `<style>`, so the CSP needs no `unsafe-inline` or nonce. No registry fetch by a CLI, unlike ADR-0011. |
| What we must do     | Keep `vue/no-v-html` at `error` in `packages/ui` and `apps/web`. Pass only text into slots that show third-party data. Pin `reka-ui` exactly and let SEC-DEPS cover `reka-ui` and its dependencies. Review the generated tokens diff in PRs. |
| Residual risks      | A vulnerability in `reka-ui` until patched. Dynamic-colour palettes on Android are not covered by the AA audit. Accessibility bugs we introduce while building components, notably the combobox. |
| Related features    | SEC-DEPS, SEC-AUTH (CSP). |

## Consequences

**Good**

- One palette, type scale and shape scale across web and Android, from one seed colour.
- Ready-made, contrast-aware colour roles: no designer needed; AA is tested automatically for the brand palette.
- The accessible behaviour of the hard widgets still comes from a headless library.
- No component-library dependency to keep in sync with upstream, unlike shadcn-vue.

**Bad**

- We write every styled component ourselves: more work per widget than copying shadcn-vue.
- Reka UI v2 will be superseded by v3: the upgrade is deferred, not avoided, and costs a pass over the wrappers.
- Extra infrastructure: tokens package, Kotlin generator, built `packages/ui`, an additional Docker stage, two lint and test gates.
- With Material You on by default, Android often will not match web, which weakens the consistency goal.
- The key-path picker remains partly custom (caret handling, insertion).

## Confirmation

- [ ] **Vuetify excluded for good reason**: a Vuetify 3 spike under the production CSP (no `unsafe-inline`, no per-request nonce) shows violations that a static container cannot fix. If it passes, reopen this decision.
- [ ] **Tokens**: running the generator on a clean checkout produces no diff; changing the seed and not regenerating fails CI.
- [ ] **Contrast**: the AA test passes for the brand palette in light and dark; a deliberately bad seed makes it fail.
- [ ] **Parity**: the same screen (login) on web and Android, brand palette, uses the same colour roles; checked by screenshot.
- [ ] **Combobox**: the key-path picker inserts `{{ trigger.subject }}` mid-text with the keyboard only and passes axe, in both languages.
- [ ] **CSP**: a page with a dialog and the combobox runs under the production CSP with zero violations.
- [ ] **Boundary**: no file outside `packages/ui` imports `reka-ui`; no raw colour values outside the tokens (lint).
- [ ] **Upgrade path**: moving `reka-ui` from v2 to v3 changes wrapper internals in `packages/ui` only, not `apps/web`.
- [ ] **Motion**: with `prefers-reduced-motion: reduce`, no component animates position or size.

## Future work

- **Sync the Material You palette from Android to web** (deferred, out of scope): the app would upload its `dynamicLightColorScheme` / `dynamicDarkColorScheme` roles to a user-preferences endpoint in `core`, and the web would override the `--md-sys-color-*` variables, with a runtime AA fallback to the brand palette. It needs an endpoint, a contracts type, a rule for several devices per user, and data-inventory coverage. Revisit only if the consistency gap proves a real problem.

## Changelog

- **2026-12-14**: amended before acceptance (issue #208). Tokens follow **Material 3 Expressive**, matching the Android client (shape scale, emphasized type, motion springs). `reka-ui` moves from a pinned v3 alpha to **stable v2**, v3 deferred until stable. New **Motion** rule: springs become CSS `linear()` easings, no motion library. `packages/ui` is gated by **Histoire** stories and **`vitest-axe`**. Placeholder seed `#E86925`. The weighted matrix is left as scored: stable v2 can only raise the chosen option's Maintenance score, which strengthens the result.

## Related

- [ADR-0003: Web front-end framework](0003-frontend-framework.md), [ADR-0007: Android client](0007-android-client.md), [ADR-0009: Target customer](0009-target-customer.md), [ADR-0011: Web component library](0011-web-component-library.md) (superseded).
- [Material 3](https://m3.material.io/), [Material Color Utilities](https://github.com/material-foundation/material-color-utilities), [Reka UI](https://reka-ui.com/docs/overview/introduction), [Material Web](https://github.com/material-components/material-web).
