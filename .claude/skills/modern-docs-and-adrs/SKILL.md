---
name: modern-docs-and-adrs
description: Writes developer-first, modern product and technical documentation (inspired by Hono, VitePress, and Starlight) alongside Architecture Decision Records (ADRs), and detects documentation drift. Use when creating or overhauling project docs, READMEs, guides, API references, getting-started pages, or recording architectural decisions.
---

# Modern Documentation & ADRs

Write high-signal, developer-first documentation modeled on modern frameworks like Hono (`hono.dev/docs`), while preserving rigorous Architecture Decision Records (ADRs) and git-backed drift detection.

Code shows **what** was built. Modern docs get a developer running in under 60 seconds, prove value with concrete metrics, and capture **why** key architectural decisions were made.

If context lacks, the agent will ask for more information before generating docs. If context is sufficient, the agent will generate a complete set of docs and ADRs in a single pass.

## When to Use

- Creating or rewriting project documentation, `README.md`, or a docs site (VitePress, Starlight, Docusaurus, Nextra)
- Documenting a public API, CLI, SDK, or multi-runtime library
- Shipping a feature that changes user-facing behavior or setup flows
- Recording a significant architectural decision (ADR) or trade-off
- Checking whether existing docs have drifted out of sync with the codebase

**When NOT to use:** Do not comment obvious code, restate types in prose, or write full docs portals for throwaway prototypes.

## Part 1: Modern Documentation Style (Hono-Inspired)

Structure documentation around developer velocity, scannability, and runnable code rather than walls of prose.

### 1. Architecture & Navigation Hierarchy

Organize multi-page documentation into clear, predictable buckets:

- **Overview / Landing:** One-line value proposition, immediate runnable snippet (under 10 lines), multi-package-manager Quick Start, and scannable feature pillars.
- **Concepts:** The "Why", architecture mental models, benchmarks, and core design philosophy.
- **Getting Started:** Environment- or runtime-specific setup guides (one focused page per target runtime/platform).
- **Guides:** Task-oriented workflows (authentication, testing, deployment, migration, agent usage).
- **API Reference:** Grouped by domain/module (`App`, `Routing`, `Context`, `Helpers`, `Middleware`), leading with signatures and minimal runnable examples.

### 2. Page Anatomy & Scannability Rules

- **Lead with Code, Not History:** Open landing pages and API sections with a minimal, copy-pasteable snippet showing the "hello world" or happy path before explaining internals.
- **Multi-Tab Command Blocks:** Always provide package manager or runtime tabs (`npm`, `yarn`, `pnpm`, `bun`, `deno`) for installation and CLI commands using standard Markdown/MDX code groups (`::: code-group` or `<Tabs>`).
- **Scannable Value Pillars:** Summarize core strengths as bold-lead bullet points with concise metrics (e.g., "**Lightweight** - Under 14 kB minified with zero dependencies" instead of vague adjectives).
- **Concrete Proof Over Claims:** Back performance or size claims with real terminal output, bundle sizes, or benchmark comparisons.
- **Use-Case & Ecosystem Tables:** Use compact Markdown tables to map use-cases, runtime compatibility matrices, or production adopters (`Project | Platform | What for`).
- **Progressive Disclosure:** Keep each section focused on one concept, ending with a direct link to the deep-dive page (`See more information about Middleware.`) and sequential `Previous / Next` page navigation.
- **LLM-Ready Context:** For modern libraries and frameworks, maintain machine-readable doc indexes (`llms.txt` / `llms-full.txt`) or clean Markdown exports so coding agents can ingest the docs directly.

### 3. README & Landing Page Blueprint

````markdown
# Project Name

One-sentence description of what it does, its core constraint/advantage, and where it runs.

```ts
// Minimal, runnable 5-8 line happy-path example
```
````

## Quick Start

::: code-group

```sh [npm]
npm create project@latest
```

```sh [pnpm]
pnpm create project@latest
```

```sh [bun]
bun create project@latest
```

:::

## Features

- **Fast** - Concrete metric or architectural reason why.
- **Zero-dependency** - Built directly on standard primitives.
- **Type-safe** - End-to-end inference without codegen.

## Use-Cases

- Building Web APIs
- Edge/serverless workers
- Full-stack type-safe RPC

## Documentation

- [Concepts](./docs/concepts.md)
- [Getting Started](./docs/getting-started.md)
- [API Reference](./docs/api.md)
- [Architecture Decisions](./docs/decisions/)

````

### 4. API & Inline Documentation

- **TypeScript / JSDoc:** Document non-obvious behavior, thrown errors, and a runnable `@example`. Never repeat parameter types already expressed in TypeScript signatures.
- **Known Gotchas:** Call out lifecycle constraints, SSR hazards, or ordering dependencies with `IMPORTANT:` blocks referencing the relevant ADR.

```ts
/**
 * Initializes the theme before first paint to prevent FOUC.
 *
 * IMPORTANT: Must run before hydration; calling later breaks SSR state.
 * See ADR-003 for rationale.
 *
 * @example
 * initializeTheme('dark')
 */
export function initializeTheme(theme: Theme): void {
  // ...
}
````

## Part 2: Architecture Decision Records (ADRs)

ADRs capture the reasoning behind significant technical decisions so future humans and agents do not re-litigate settled trade-offs.

### When to Write an ADR

- Choosing a framework, database, runtime, or major dependency
- Designing a core data model, auth strategy, or API protocol (REST vs. RPC vs. GraphQL)
- Choosing build, CI/CD, or hosting infrastructure
- Any decision that is expensive to reverse

### Match Existing Conventions First

Before creating an ADR, inspect the repository for existing ADRs or config (e.g., `.adr-dir`, `docs/adr/`, `docs/decisions/`). Match the existing directory, numbering scheme (`0004-title.md` vs. `ADR-004-Title.rst`), and heading structure. Only use the default layout below when no convention exists.

**This repo (AREA):** docs are a VitePress site in `apps/docs` (pnpm workspace). Pages live in `apps/docs/src/` (`srcDir`), ADRs in `apps/docs/src/adr/NNNN-slug.md`.

- Create an ADR with `pnpm docs:new-adr "Title"` (template: `apps/docs/templates/adr.md`), never by hand-numbering.
- Frontmatter is required: `status`, `date`, `decision-makers`, `supersedes`, `superseded-by`. The H1 is `# ADR-NNNN: Title`. The sidebar and `/adr/` index are generated from these, so no manual index edit.
- Links between pages are relative and must resolve inside `apps/docs/src` (dead links fail `pnpm docs:build`). Link repo files outside it (e.g. `CLAUDE.md`) with a GitHub URL.
- Wrap `{{ }}` in inline code or a fence: bare, Vue evaluates it. Mermaid fences are supported.
- Verify with `pnpm docs:build`.

### Weighted decision matrix (required in every AREA ADR)

Every ADR that picks between options contains a `### Weighted decision matrix` as the last subsection of `## Options compared`. No matrix means the ADR is not ready. It has these parts, in this order, in this exact style:

1. **Rules line.** One paragraph, always the same: scores go from 1 (poor) to 5 (best); weights come from the decision drivers (**3** must-have, **2** important, **1** nice to have); **Total = Σ (weight × score)**; the last row recomputes with every weight at 1 to check the result does not depend on the weights.
2. **Scoring rubric.** A table `Criterion | Weight | 1 means | 3 means | 5 means`, one row per criterion, each cell a concrete observable fact, never "bad / ok / good". Two agents given the rubric must produce the same scores.
3. **Matrix.** Columns `Criterion | Weight | <options>`. Options: at least 3, including "do nothing / keep the current approach" when it is a real choice. The chosen option's header and every one of its cells are **bold**. Rows: 5 to 8 criteria, each traced to a decision driver, sorted by weight descending, numbered. Scores are integers. Last two rows: `**Weighted total** (max N)` and `Equal weights (max M)`, where N = 5 × sum of weights and M = 5 × number of criteria.
4. **Score notes.** A bullet list with one bullet per criterion whose scores differ by 2 or more across options, giving the evidence behind the extremes. A claim not tested in this repo says "not tested here"; a claim from memory is verified (package contents, docs, a spike) before it is written.
5. **Limit of this result.** Always present, four sentences at most: the winner's margin over the runner-up; the criteria that margin rests on; the **flip test** (a concrete weight change, with the recomputed totals, that makes the runner-up win, or "none within 3 → 1 on any single criterion"); and whether the equal-weights row agrees. If the winner is not first in the weighted total, or is not first under equal weights, say so and why the decision still stands. A flip that is plausible becomes an item in the ADR's `## Confirmation`.

Compute every total with a script, never by hand, and put the recomputed numbers in the flip test.

Example (fictional options; copy the shape, not the content):

```markdown
### Weighted decision matrix

Scores go from 1 (poor) to 5 (best). Weights come from the decision drivers: **3** = must-have, **2** = important, **1** = nice to have. **Total = Σ (weight × score)**. The last row recomputes with every weight at 1, to check the result does not depend on the weights we chose.

| Criterion | Weight | 1 means | 3 means | 5 means |
| :-- | :-: | :-- | :-- | :-- |
| 1. Meets the requirement | 3 | Fails a must-have | Meets it with a workaround | Meets it natively |
| 2. Operability | 3 | Manual restarts and upgrades | Documented procedure, some manual steps | One command, no manual step |
| 3. Team knowledge | 2 | Nobody has used it | One member has | Most of the team has |
| 4. Security posture | 2 | Open advisories, no fix | Maintained, no hardening guide | Maintained, documented hardening |
| 5. Footprint | 1 | More than 1 GB or 3 containers | Around 300 MB, 2 containers | Under 100 MB, 1 container |

| Criterion                    | Weight | **Option A** | Option B | Option C |
| :--------------------------- | :----: | :----------: | :------: | :------: |
| 1. Meets the requirement     | 3      | **5**        | 4        | 2        |
| 2. Operability               | 3      | **5**        | 3        | 5        |
| 3. Team knowledge            | 2      | **3**        | 5        | 2        |
| 4. Security posture          | 2      | **4**        | 4        | 3        |
| 5. Footprint                 | 1      | **2**        | 4        | 5        |
| **Weighted total** (max 55)  |        | **46**       | 43       | 36       |
| Equal weights (max 25)       |        | **19**       | 20       | 17       |

Score notes:

- **Meets the requirement**: Option C lacks feature X (checked in its 4.2 docs), so 2.
- **Operability**: Options A and C upgrade with one command; Option B needs a manual schema step (not tested here).
- **Footprint**: Option A needs two containers; Option C is a library, so 5.

**Limit of this result**: Option A leads Option B by 3 points, resting on operability and the requirement. Lowering the operability weight from 3 to 1 makes Option B win, 37 to 36. Equal weights also favour Option B (20 to 19), so the decision depends on operability being a must-have; this goes in `## Confirmation` as a check of the one-command upgrade.
```

### Default ADR Template (`docs/decisions/ADR-001-title.md`)

```markdown
# ADR-001: Use PostgreSQL for primary database

## Status

Proposed | Accepted | Superseded by ADR-XXX | Deprecated

## Date

2026-01-15

## Context

Key requirements and constraints driving the decision:

- Relational data model with ACID transactions
- Full-text search without operating a separate search cluster
- Managed hosting suitable for a small team

## Decision

Use PostgreSQL with Prisma ORM.

## Alternatives Considered

### MongoDB

- **Pros:** Flexible schema, fast initial prototyping
- **Cons:** Relational domain requires manual joins or duplication
- **Rejected:** Poor fit for transactional relational invariants

### SQLite

- **Pros:** Zero configuration, fast local reads
- **Cons:** Single-writer bottleneck in multi-instance production
- **Rejected:** Does not scale horizontally for concurrent writes

## Consequences

- Type-safe queries and migrations out of the box
- Built-in full-text search removes need for Elasticsearch
- Team requires standard SQL/Postgres operational knowledge
```

**Lifecycle:** `PROPOSED -> ACCEPTED -> (SUPERSEDED or DEPRECATED)`. Never delete superseded ADRs; link the new ADR to the old one.

## Part 3: Documentation Drift & Prose Quality

### Git-Based Drift Detection

Never guess whether documentation is up to date from how confident the prose sounds. Check commit ancestry:

```sh
code=$(git log -1 --format=%H -- src/router.ts)
doc=$(git log -1 --format=%H -- docs/routing.md)

if [ "$code" = "$doc" ]; then
  echo "current: changed together"
elif git merge-base --is-ancestor "$doc" "$code"; then
  echo "stale: code changed after doc"
elif git merge-base --is-ancestor "$code" "$doc"; then
  echo "current: doc changed after the code"
else
  echo "can't tell: divergent or shallow history"
fi
```

If history is shallow or divergent, report `"can't tell"` rather than claiming docs are current.

### Prose & Changelog Rules

- **Cut fluff:** Replace stock marketing intros ("In today's fast-paced world...") with concrete facts, commands, and trade-offs.
- **Preserve precision:** Keep exact CLI flags, file paths, units, version constraints, and caveats intact when editing prose.
- **Append-only changelogs:** Never rewrite or collapse historical entries in `CHANGELOG.md`; append dated entries explaining what changed and why.
- **Agent rules (`CLAUDE.md` / `AGENTS.md`):** Keep project conventions, build/test commands, and links to ADRs updated so coding agents follow repository standards automatically.

## Verification Checklist

- [ ] Landing page / README opens with a one-liner, minimal runnable code snippet, and multi-runtime Quick Start
- [ ] Features and benchmarks use concrete numbers/proof rather than generic adjectives
- [ ] Docs follow a clean hierarchy (`Concepts`, `Getting Started`, `Guides`, `API Reference`) with progressive links
- [ ] Significant architectural choices have numbered ADRs with alternatives and consequences
- [ ] Drift checks use `git merge-base` and report `"can't tell"` when history is inconclusive
