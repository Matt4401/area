# CLAUDE.md

Context for AI agents working on this repository. Requirements and decisions live in the docs site (`apps/docs`, VitePress); this file only points to them.

## The project in one paragraph

AREA is an automation platform inspired by IFTTT and Zapier. Users subscribe to third-party **Services**, then build **workflows** where an **Action** (an event detected in a service) triggers one or more **REActions** (tasks performed in a service). The product is made of an **application server**, a **web client** and an **Android mobile client**. The team acts as software architects: understand the need, compare alternatives, integrate existing components, prove choices with PoCs, and defend the trade-offs. Code we write is mostly business logic and glue.

> Interconnecting two APIs is not the hard part. Assembling many parts into one product that runs on its own, survives its own failures, and can be handed to someone else is.

## Where things live

- **Subject (verbatim)**: `apps/docs/subject/` (`area-project.pdf`, `area-additional_features.pdf`, `area-security_evidence.pdf`). The pages below summarise it; read the PDF only for exact wording or unclear points.
- **Stack decisions**: ADRs in [apps/docs/src/adr/](apps/docs/src/adr/), the source of truth. Do not assume a stack that is not in the code or an ADR; anything not covered by an ADR (e.g. the workflow engine) is still open. New ADRs: `apps/docs/templates/adr.md` via `apps/docs/scripts/new-adr.mjs`.
- **Requirements** (common base: auth, workflows, data between nodes, hooks, clients, API, build): [apps/docs/src/requirements.md](apps/docs/src/requirements.md). Read it before touching workflow, auth, hook, client or API code.
- **MVP scope**: [apps/docs/src/mvp.md](apps/docs/src/mvp.md).
- **Milestones, quantities (S, A+R, D), documentation deliverables**: [apps/docs/src/project-management/milestones.md](apps/docs/src/project-management/milestones.md).
- **Additional features catalogue**: skill `area-feature-catalogue`. **Security evidence notes**: skill `area-security-evidence`.
- The repo is a **pnpm workspace** (Node version in `.nvmrc`).
