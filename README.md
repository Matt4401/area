# AREA

AREA is an automation platform in the spirit of IFTTT and Zapier, built as an Epitech third-year project.

Users connect third-party **services** (mail, storage, messaging, and so on), then build **workflows**: an **Action** (an event detected in a service, such as a new email) triggers one or more **REActions** (tasks performed in a service, such as saving an attachment or sending a message). Workflows run on the server, so they keep working when no client is open.

The product has three parts:

- an **application server** that holds the business logic, the service connectors and the workflow engine;
- a **web client**, where workflows are built;
- an **Android client**, where workflows are listed, turned on or off, and their runs are shown.

## Team

| Member | Email |
|---|---|
| Charles Mahoudeau | charles.mahoudeau@epitech.eu |
| Ethan Charpentier | ethan.charpentier@epitech.eu |
| Matthieu Coraleau | matthieu.coraleau@epitech.eu |
| Noé Caillaud | noe.caillaud@epitech.eu |

## Stack

The choices below are recorded as architecture decision records (ADRs) in [apps/docs/src/adr/](apps/docs/src/adr/):

- **Back end**: TypeScript + NestJS, one `core` service plus one service per connector
- **Web**: Vue 3 + Vite
- **Mobile**: Android with Jetpack Compose
- **Persistence**: PostgreSQL with Drizzle ORM
- **Deployment**: Docker Compose, with Kubernetes as the target

The MVP scope is described in [apps/docs/src/mvp.md](apps/docs/src/mvp.md).

## Repository

This is a pnpm workspace (Node.js 26+, pnpm 12.23.0 via `corepack enable`).

```sh
pnpm install   # also installs the Git hooks
pnpm build
pnpm docs:dev  # documentation site
```

Full development setup (prerequisites, Git hooks, Claude Code plugins, commands, workflow) is in [CONTRIBUTING.md](CONTRIBUTING.md).

| Path | Content |
|---|---|
| [apps/docs/](apps/docs/) | Documentation site (VitePress): ADRs, MVP scope |
| [packages/](packages/) | Shared libraries (`@area/*`); `placeholder` only proves the pipeline for now |
