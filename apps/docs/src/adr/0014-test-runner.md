---
status: proposed
date: 2026-12-07
decision-makers: AREA team
supersedes: —
superseded-by: —
---

# ADR-0014: Test runner

> **Decision:** **Vitest** for every package, back end included, with SWC to emit decorator metadata for NestJS.
> **Why:** the Vite web client already needs Vitest, so one runner means one config and one set of habits across the monorepo.

## Context

Issue #52 asks for one shared test setup. The web client (ADR-0003) runs on Vite, where Vitest is the natural runner. The back end is NestJS (ADR-0002), whose default is Jest. Having both would mean two configs, two mocking APIs and two sets of CLI flags for a four-person team.

## Decision drivers

1. **One runner** in every package, so `pnpm test` behaves the same everywhere.
2. **NestJS compatibility**: dependency injection reads `emitDecoratorMetadata` output.
3. **Speed** of the feedback loop.
4. **Low setup cost** and a shared preset.

## Options compared

|                    | **Vitest + unplugin-swc**                  | Jest (ts-jest or SWC)             | Jest back end, Vitest web   |
| :----------------- | :----------------------------------------- | :-------------------------------- | :-------------------------- |
| One runner         | 🟢 **Everywhere**                          | 🟡 Web needs a Jest/Vue setup     | 🔴 Two runners              |
| Nest compatibility | 🟡 Needs SWC plugin (one dev dependency)   | 🟢 Default, documented            | 🟢 Default                  |
| Speed              | 🟢 Fast, native ESM                        | 🟡 Slower TypeScript transform    | 🟡 Mixed                    |
| Setup cost         | 🟡 Preset in `@area/vitest-config`         | 🟡 ESM support is still awkward   | 🔴 Two presets to maintain  |

## Decision

Vitest everywhere. `@area/vitest-config` exports a `node` preset (SWC, so `design:paramtypes` is emitted) and a `web` preset (jsdom). `apps/core` tests prove the metadata is emitted (Nest DI boots in them).

## Security

| Aspect         | Content                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------- |
| Attack surface | Dev-only: adds `vitest`, `unplugin-swc` and `@swc/core` (a native build script) to the lockfile |
| What we get    | No runtime exposure; tests never ship in images                                                 |
| What we must do | Keep them under `devDependencies`; SEC-DEPS scanning covers them                               |
| Residual risks | Supply-chain compromise of a dev dependency                                                     |
| Related features | SEC-DEPS                                                                                      |

## Consequences

- One runner, one preset; Jest APIs are not available (`vi` instead of `jest`).
- Nest apps depend on `unplugin-swc` staying compatible with Vitest; if it breaks, fall back to Jest for the back end and supersede this ADR.
- `@swc/core` needs its build script allowed in `pnpm-workspace.yaml`.
