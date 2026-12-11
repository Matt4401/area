---
status: proposed
date: 2026-12-11
decision-makers: AREA team
supersedes: —
superseded-by: —
---

# ADR-0019: Core module imports use a package.json imports alias

> **Decision:** modules of `core` reach each other through the Node `#modules/<name>/...` alias declared in `package.json` `imports`; `../` is banned in `core`. A per-module ESLint block, generated from `src/modules/*`, forbids another module's `*.repository` and `*.schema`.
> **Why:** the boundary of [ADR-0006](0006-mvp-service-split.md) needs an import path the linter can read without guessing; Node, tsc and Vite resolve `imports` natively, so no post-build rewrite or extra dependency is needed.

## Context

The rule shipped for issue #52 matched relative paths (`../*/**/*.repository`). It flagged a module's own `../x.repository` and missed any import that did not look like a sibling path. ADR-0006 requires that a `core` module never imports another module's repository or schema, so the rule must be reliable (issue #74). Modules need an absolute import path that names the module, and the compiled output (`tsc`, ESM, `rewriteRelativeImportExtensions`) must still run under Node.

## Decision drivers

1. **Rule reliability**: the import text alone says which module is targeted.
2. **No build-time rewrite step** that can drift from what tests and the editor resolve.
3. **Same resolution in tsc, Vitest, ESLint and Node.**
4. **Little new tooling.**

## Options compared

### Weighted decision matrix

Scores go from 1 (poor) to 5 (best). Weights come from the decision drivers: **3** = must-have, **2** = important, **1** = nice to have. **Total = Σ (weight × score)**. The last row recomputes with every weight at 1, to check the result does not depend on the weights we chose.

| Criterion | Weight | 1 means | 3 means | 5 means |
| :-- | :-: | :-- | :-- | :-- |
| 1. Rule reliability | 3 | Rule guesses from file layout | Alias, but not enforced | Alias is the only cross-module path |
| 2. No rewrite step | 3 | Rewrite replaces the compiler | Post-build rewrite | Resolved natively at runtime |
| 3. One resolution everywhere | 2 | Each tool configured apart | Mirrored in two places | One declaration read by all |
| 4. Little new tooling | 1 | New compiler | One extra dependency | None |

| Criterion | Weight | **`#imports`** | `@/` + `tsc-alias` | `@/` + SWC `paths` |
| :-- | :-: | :-: | :-: | :-: |
| 1. Rule reliability | 3 | 5 | 5 | 5 |
| 2. No rewrite step | 3 | 5 | 3 | 3 |
| 3. One resolution everywhere | 2 | 4 | 2 | 2 |
| 4. Little new tooling | 1 | 5 | 3 | 1 |
| **Weighted total** (max 45) | | **43** | 31 | 29 |
| Equal weights (max 20) | | **19** | 13 | 11 |

Score notes:

- `#imports`: tsc (`customConditions`), Vite (`resolve.conditions`) and Node read the same `imports` map; the condition `@area/source` selects `src`, the default selects `dist`. Costs a 4 on criterion 3 because the condition is declared in two config files (`nest.json`, Vitest preset).
- `tsc-alias` rewrites specifiers after `tsc`; `paths` must be mirrored in Vitest.
- SWC `paths` replaces `tsc` as the build, which drops type-checking from the build.

**Limit of this result**: the alias prefix must start with `#`, not the more common `@/`. A bundler-based build would flip the result, since bundlers resolve `paths` natively.

## Decision

- `apps/core/package.json` declares `"#modules/*.ts"`, mapped to `./src/modules/*.ts` under the `@area/source` condition and to `./dist/modules/*.js` otherwise. Imports keep the `.ts` suffix, like the rest of `core`.
- **Convention**: between modules, and from files outside any module, use `#modules/<name>/<file>.ts`. Inside a directory, use `./`. `../` is forbidden in `core`; code in a subfolder reaches its own module through the alias too.
- `@area/eslint-config/core` exports `coreBoundaries(modulesDir)`: one block per directory of `src/modules`, so a new module is guarded as soon as its folder exists. A module may not import another module's `*.repository` or `*.schema`. Files outside modules may import no module's repository or schema, and may not use `./modules/...`.

## Security

| Aspect              | Content |
| ------------------- | ------- |
| Attack surface      | None added: build-time and lint-time convention |
| What we get         | A reliable guard on the data-ownership boundary of ADR-0006, so one module cannot read another's tables |
| What we must do     | Keep the `imports` map and `coreBoundaries` in step with the `*.repository` and `*.schema` naming |
| Residual risks      | A module can still reach another's data under a different file name, or with a dynamic `import()` of a computed string; review catches those |
| Related features    | — |

## Consequences

- New modules need no configuration: the alias and the lint block already cover them.
- The `.ts` suffix and the `#` prefix are part of the convention; editors that do not read `imports` conditions need the `@area/source` condition (set in `@area/tsconfig/nest.json`).
- Connectors and other apps keep their own layout; this ADR covers `core` only.
