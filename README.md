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

This is a pnpm workspace. Required versions:

- **Node.js 26 or later**, pinned in [.nvmrc](.nvmrc) and `engines` in [package.json](package.json). `pnpm install` fails on an older Node (`engineStrict` in [pnpm-workspace.yaml](pnpm-workspace.yaml)).
- **pnpm 12.23.0**, pinned with `packageManager` in [package.json](package.json). Enable it with `corepack enable`.

```sh
pnpm install
pnpm build          # build every package, dependencies first
pnpm lint           # ESLint on every package
pnpm typecheck      # tsc / vue-tsc on every package
pnpm test           # tests of every package
pnpm format         # Prettier, write
pnpm format:check   # Prettier, check only (CI)
pnpm web:dev        # run the web client locally (http://localhost:5173)
pnpm docs:dev       # run the documentation site locally
pnpm docs:new-adr   # create a new ADR from the template
```

`build`, `lint`, `typecheck` and `test` run with `pnpm -r`, which orders packages by their workspace dependencies. `format` runs once from the root. Shared configs live at the root: `eslint.config.js`, `prettier.config.js`, `tsconfig.base.json`. Each package extends them and defines its own `build`, `lint`, `test` and `typecheck` scripts.

| Path | Content |
|---|---|
| [apps/web/](apps/web/) | Web client (Vue 3 + Vite, Tailwind CSS, vue-i18n in French and English) |
| [apps/docs/](apps/docs/) | Documentation site (VitePress): ADRs, MVP scope |
| [packages/](packages/) | Shared libraries (`@area/*`); `placeholder` only proves the pipeline for now |

## Web client

```sh
cp apps/web/.env.example apps/web/.env   # optional: API base URL, not used yet
pnpm web:dev                             # dev server with hot reload on http://localhost:5173
pnpm web:build                           # static bundle in apps/web/dist/
pnpm web:preview                         # serve the built bundle locally to check it
```

The language follows the browser on the first visit (French if the browser is in French, English otherwise), and the switcher's choice is remembered in `localStorage`. Light and dark themes follow the system setting. Component tests use Vitest, jsdom and Testing Library, and `eslint-plugin-vuejs-accessibility` runs as part of `pnpm lint`.
