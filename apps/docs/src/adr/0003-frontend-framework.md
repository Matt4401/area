---
status: proposed
date: 2026-11-25
decision-makers: AREA team (4 members)
supersedes: —
superseded-by: —
---

# ADR-0003: Web front-end framework

> **Decision:** the web client is a **Vue 3 single-page app built with Vite**, in TypeScript.
> **Why:** it is the team's choice, it shares TypeScript contracts with the NestJS back end, and it covers the Builder, i18n and accessibility needs without a full-stack framework.

## Context

The web client is where users register, connect services and **build workflows** (the Builder is web only). It talks to the `gateway` through the OpenAPI-described HTTP API ([ADR-0002](0002-backend-framework.md)). We need to decide **which framework the web client is written in**.

Requirements from the subject that weigh on the choice:

- **Builder**: assemble a chain of nodes (trigger, ≥ 4 reactions, one condition with two branches) and map data between them (`{{ trigger.subject }}`).
- **No hard-coded catalogue**: forms for Actions and REActions are generated from `about.json`.
- **WCAG AA**, with a committed accessibility audit.
- **At least two languages** on the whole main flow.
- **No full-stack framework** mixing client and server in one codebase (Next.js, Nuxt in server mode, SvelteKit, …).
- Back end is **TypeScript / NestJS** in a monorepo with a shared `contracts` package.

## Decision drivers

1. **Builder feasibility**: a maintained node-graph editor library exists, with keyboard support.
2. **Shared contracts**: types from `contracts` and an API client generated from OpenAPI are used as-is.
3. **Accessibility and i18n**: mature libraries for both, so WCAG AA and two languages are reachable.
4. **Team fit**: the team prefers it and can be productive quickly.
5. **Pure client**: runs as a static SPA served by its own container, no server-side code.

## Evidence

The team listed four candidates and voted in Notion (AREA › Architecture › Ranking):

| Candidate | Team signal | Result   |
| --------- | ----------- | -------- |
| React     | —           |          |
| **Vue**   | 🔥🔥         | **Chosen (Vue 3 + Vite)** |
| Svelte    | —           |          |
| Angular   | —           |          |

> ⚠️ **Gap:** unlike the back end, **no front-end spike is recorded**, and the reasons for the vote are not written down. The subject requires selection documents "backed by exploratory code". Before this ADR moves to `accepted`, the PoC in [Confirmation](#confirmation) must be done and its results added here.

**PoC results (2026-12-15, [#254](https://github.com/Matt4401/area/issues/254)).** The PoC is the Builder itself, built on this stack through epic #40 (#246 to #253). Nine of the twelve [Confirmation](#confirmation) checks pass, each backed by a test or a recorded run. Three are open: one is partial (i18n), and two need the run history screen, which does not exist yet (XSS in the run history, URL scheme). This ADR stays `proposed` until they pass. How the Builder is built, and why it is a canvas: [Workflow Builder](../builder.md). The accessibility runs: [Accessibility report](../accessibility.md). The learning-curve scores of the matrix were not measured; the PoC shows the stack can carry the Builder, not how fast a newcomer learns it.

## Options compared

|                         | React        | **Vue 3**      | Svelte       | Angular       |
| :---------------------- | :----------- | :------------- | :----------- | :------------ |
| 1. Builder library      | 🟢 React Flow | 🟢 **`@xyflow/vue`** | 🟢 Svelte Flow | 🟡 Fewer options |
| 2. Shared contracts     | 🟢 Yes        | 🟢 **Yes**      | 🟢 Yes        | 🟢 Yes         |
| 3. Accessibility / i18n | 🟢 Yes        | 🟢 **Yes**      | 🟡 Partial    | 🟢 Yes         |
| 4. Team fit             | 🟡 —          | 🟢 **Voted**    | 🟡 —          | 🔴 Heavy       |
| 5. Pure client (SPA)    | 🟢 Yes        | 🟢 **Yes**      | 🟢 Yes        | 🟢 Yes         |
| XSS: escaped by default | 🟢 Yes (`dangerouslySetInnerHTML` escape hatch) | 🟢 **Yes (`v-html` escape hatch)** | 🟢 Yes (`{@html}` escape hatch) | 🟢 Yes (sanitises `[innerHTML]`) |

- **React**: the largest ecosystem and strong accessibility tooling (e.g. React Aria). React Flow and Vue Flow now come from the same xyflow team, so the Builder no longer separates React from Vue. A real alternative, rejected on team preference rather than capability.
- **Vue 3**: Single File Components and the Composition API keep templates close to HTML, which helps accessibility reviews. `@xyflow/vue` (Vue Flow v2, MIT) covers the Builder, `vue-i18n` covers languages, Pinia and Vue Router are official. Vite is its native build tool.
- **Svelte**: lightest runtime, but a smaller ecosystem for a11y components and i18n, and the official tooling pushes toward SvelteKit (full stack), which the subject discourages.
- **Angular**: complete and opinionated (router, i18n, CDK a11y built in), but the heaviest to learn and to set up for a 4-person team on a short schedule.

### Weighted decision matrix

Scores go from 1 (poor) to 5 (best). Weights come from the decision drivers: **3** = must-have, **2** = important, **1** = nice to have. **Total = Σ (weight × score)**. The last row recomputes with every weight at 1, to check the result does not depend on the weights we chose.

Scoring rubric:

| Criterion                 | Weight | 1 means                                             | 3 means                                                   | 5 means                                                       |
| :------------------------ | :----: | :-------------------------------------------------- | :-------------------------------------------------------- | :------------------------------------------------------------ |
| 1. Builder library        | 3      | No xyflow port or maintained node-editor library    | Port exists but is the youngest or a smaller project      | The original xyflow library, with the most examples and users |
| 2. Accessibility / i18n   | 3      | No headless accessibility kit or i18n library       | Small ecosystem: few accessibility kits, one i18n library | Maintained accessibility kit and built-in or standard i18n    |
| 3. Team fit (vote)        | 3      | Nobody on the team chose it                         | Half of the team would accept it                          | First choice of the team vote                                 |
| 4. Shared contracts       | 2      | Server types cannot be imported                     | Partial type sharing                                      | Imports the same TypeScript contracts package                 |
| 5. Learning curve         | 2      | Modules, RxJS and decorators on top of the language | JSX and the hooks rules                                   | Single File Components close to HTML, CSS and script          |
| 6. Pure client (SPA)      | 1      | Needs a server runtime to work                      | Server runtime recommended                                | Ships as static files                                         |
| 7. XSS escaped by default | 1      | Nothing escaped by default                          | Escaped only through an opt-in helper                     | Escaped by default and raw HTML sanitised                     |

| Criterion                   | Weight | React | **Vue 3** | Svelte | Angular |
| :-------------------------- | :----: | :---: | :-------: | :----: | :-----: |
| 1. Builder library          | 3      | 5     | **4**     | 3      | 2       |
| 2. Accessibility / i18n     | 3      | 5     | **4**     | 3      | 5       |
| 3. Team fit (vote)          | 3      | 3     | **5**     | 2      | 1       |
| 4. Shared contracts         | 2      | 5     | **5**     | 5      | 5       |
| 5. Learning curve           | 2      | 3     | **5**     | 4      | 1       |
| 6. Pure client (SPA)        | 1      | 5     | **5**     | 4      | 5       |
| 7. XSS escaped by default   | 1      | 4     | **4**     | 4      | 5       |
| **Weighted total** (max 75) |        | 64    | **68**    | 50     | 46      |
| Equal weights (max 35)      |        | 30    | **32**    | 25     | 24      |

Score notes:

- **Builder library**: React Flow is the original xyflow library, with the most examples and users; `@xyflow/vue` follows it from the same team (4). Svelte Flow is the youngest port (3). Angular has no xyflow port; options are smaller projects such as `ngx-graph` or Foblex Flow (2).
- **Accessibility / i18n**: React has React Aria and `react-intl`; Angular ships the CDK `a11y` module and built-in i18n (both 5). Vue relies on `vue-i18n` and fewer headless a11y kits (4). Svelte's ecosystem is the smallest (3).
- **Learning curve**: Vue Single File Components are HTML, CSS and script in one file, close to what everyone knows; React needs JSX and the hooks rules; Angular needs modules, RxJS and decorators.
- **XSS**: Angular gets 5 because it sanitises `[innerHTML]`; the others only escape interpolation and leave a raw-HTML escape hatch.

**Limit of this result**: Vue wins by 4 points over React, and only thanks to the two team criteria: without team fit and learning curve, React scores 49 and Vue 43. Lowering the team fit weight from 3 to 1 ties them (58 to 58), and equal weights agree (32 to 30). We accept this: with a short schedule, the framework the team is fastest with matters more than React's ecosystem lead, and the Builder library no longer separates them. The front-end PoC in [Confirmation](#confirmation) must confirm the learning-curve scores.

## Decision

### Stack

| Layer          | Choice                                      | Why                                                       |
| -------------- | ------------------------------------------- | --------------------------------------------------------- |
| Framework      | Vue 3, Composition API, `<script setup>`    | Team choice                                               |
| Language       | TypeScript (`strict`)                       | Imports `contracts` from the monorepo                     |
| Build          | Vite                                        | Native Vue tooling, fast dev server, static output        |
| Routing        | Vue Router                                  | Official                                                  |
| Server state   | TanStack Vue Query                          | Cache, invalidation and polling for API data (see [Web data layer](#web-data-layer)) |
| Local state    | Pinia                                       | Official, typed; client-only state (session, Builder draft) |
| Builder        | `@xyflow/vue` (MIT, free tier) + `@dagrejs/dagre` (MIT) | Node-graph canvas; extra features built in-house (see below) |
| i18n           | `vue-i18n`                                  | Two languages on the whole main flow                      |
| API client     | `openapi-typescript` types + `openapi-fetch` | Generated from the OpenAPI description: no hand-written request types, drift caught at build |
| Delivery       | Static files served by a web server container | No server-side code in the client                       |

### Rules

| Topic          | Rule                                                                                                                 |
| -------------- | -------------------------------------------------------------------------------------------------------------------- |
| Business logic | None in the client. Workflow validation, key-path checks and the catalogue live on the server.                       |
| Catalogue      | Action and REAction forms are rendered from `about.json`. No service is hard-coded.                                  |
| Text           | Every user-visible string goes through `vue-i18n`. A lint rule rejects raw strings in templates.                     |
| Accessibility  | Automated a11y checks (e.g. axe) run in CI on the main flow pages. Manual keyboard and screen-reader checks for the Builder. |
| SSR            | No Nuxt / SSR. The client is a pure SPA.                                                                              |

### Web data layer

Three concerns, three tools, each kept to its own job.

| Concern | Choice | Rule |
| ------- | ------ | ---- |
| Calling the API | **`openapi-typescript`** generates types from `core`'s `/api/openapi.json` ([ADR-0017](0017-openapi-generation-from-zod-contracts.md)); **`openapi-fetch`** (~6 kB) calls it with those types | One script regenerates the types; CI fails when they are stale. Errors are turned into the common error schema as a typed error. Cookies are sent on the same origin ([ADR-0021](0021-authentication-with-better-auth.md)). |
| Server state | **TanStack Vue Query** | Every read of API data goes through a query: catalogue, workflows, runs (polled). Mutations invalidate the queries they change. No API data copied into Pinia. |
| Local state | **Pinia** | Only state the server does not own: the session (fed by `GET /api/auth/me`), the Builder draft and its undo history. |

| Alternative | Why not |
| ----------- | ------- |
| Hey API / Orval (generated SDK and query hooks) | More convenient, but a large generated runtime to review and version. `openapi-fetch` keeps the generated part to types only. |
| Hand-written `fetch` with `@area/contracts` types | No codegen, but routes and payloads can drift from what `core` actually serves. |
| Pinia only (no Vue Query) | One tool fewer, but caching, deduplication, invalidation, loading and error states and run polling written by hand on every screen. |
| Composables only | Enough for a few screens; the same hand-written cache problem appears with the Builder and run history. |

### Builder

The Builder is a canvas built on **`@xyflow/vue`**, the Vue Flow v2 package now maintained by xyflow. The older `@vue-flow/core` repository is archived.

**Licensing.** The library is MIT and free. **Vue Flow Pro** is a paid subscription (from $169/month) that sells Pro Examples, support, prioritised issues and the right to hide the attribution. It does **not** unlock library components: Background, MiniMap, Controls, NodeResizer, NodeToolbar and Panel are all in the free package. We do not subscribe, and:

- the xyflow attribution stays visible on the canvas;
- features shown in the Pro Examples are **written by us from scratch**. Pro Example code is under a commercial licence and is never copied into the repo.

**Features we build ourselves**

| Feature             | How                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------- |
| Copy / paste        | Copy selected nodes to an in-page clipboard, paste with new ids and remapped `{{ }}` keys |
| Undo / redo         | Snapshots of graph and layout in the Pinia store                                        |
| Auto layout         | `@dagrejs/dagre` (MIT). `elkjs` is rejected because it is EPL-2.0 / GPL-3.0              |
| Helper lines / snap | Not built: dagre places steps and "Tidy up" lays them out again                         |
| Keyboard editing    | Add, select, connect and delete nodes without a mouse (WCAG AA)                         |

**The canvas must enforce the structural rules.** A free-form graph editor lets users draw shapes the subject forbids: merging branches, a nested condition, a third branch. Every edit (connect, paste, delete) goes through a guard that rejects invalid shapes **before** they reach the store. The server still validates at save time. The client guard only gives earlier feedback.

**Rejected alternative: list builder.** A Zapier-style vertical list with plain Vue components needs no library, is accessible by default, and cannot express an invalid shape. It is rejected for the canvas's clearer view of branches in the demo. It stays the **fallback** if the canvas cannot meet WCAG AA.

## Security

The web client's main risk is **cross-site scripting (XSS)**. AREA displays a lot of content written by third parties: email subjects, file names, messages, run outputs, node results in the data-mapping preview. If any of it is rendered as HTML, an attacker who sends the user an email can run script in the user's session, read their workflows and act on their behalf.

### How Vue protects us, and where it stops

| Sink | Behaviour | Our rule |
| ---- | --------- | -------- |
| `{{ value }}` interpolation | Inserted as **text**, HTML-escaped | ✅ Default way to display any data |
| `:attr="value"` binding | Set as an attribute value, escaped | ✅ Allowed, except URLs (below) |
| **`v-html="value"`** | Inserted as **raw HTML, no escaping** | ❌ **Forbidden.** ESLint `vue/no-v-html` set to `error` in CI |
| `:href` / `:src` with data | Vue does **not** check the scheme: `javascript:alert(1)` runs on click | ⚠️ URLs from data go through one helper that only allows `http:` and `https:` |
| `innerHTML` in a custom directive or a library | Bypasses Vue entirely | ❌ Forbidden; Builder node components render through Vue templates only |
| Runtime template compilation | A string compiled as a template can run expressions | ❌ We ship Vite's **runtime-only** build: templates are compiled at build time, never at runtime |

**`v-html` in detail.** It is the one Vue feature that turns data into markup. Every value we display can come from a third party, so no value is ever safe for `v-html`. If rich text is ever required (e.g. an HTML email preview), it goes through **one** dedicated component that sanitises with DOMPurify, and that component is reviewed as a security change. Everywhere else, the lint rule makes `v-html` a build failure, so it cannot slip in during a review.

**Key paths look like Vue templates.** `{{ trigger.subject }}` uses the same braces as Vue. This is safe only because Vue interprets braces in **compiled templates**, never in **data**: a workflow parameter containing `{{ … }}` is displayed as text. This holds as long as the runtime compiler is not shipped (rule above), and substitution itself happens on the server, never in the browser.

| Aspect          | Content |
| --------------- | ------- |
| Attack surface  | Every screen that displays third-party data: run history, data-mapping preview, node outputs, connector descriptions from `about.json`. |
| What we get     | Automatic escaping of interpolation and bindings. Precompiled templates, which make a strict CSP possible. |
| What we must do | The rules in the table above. A **Content Security Policy** served by the web container: `script-src 'self'`, no `unsafe-inline`, no `unsafe-eval`, `object-src 'none'`, `frame-ancestors 'none'`. **Session token not readable by JavaScript** (httpOnly, `SameSite` cookie), so even a successful XSS cannot steal it; this implies CSRF protection on state-changing requests. Final choice in the authentication ADR. |
| Residual risks  | XSS in a third-party component we do not control (e.g. inside `@xyflow/vue`); covered by the CSP and dependency scanning. An XSS can still act in the user's open session, even if it cannot steal the token. |
| Related features | SEC-AUTH, SEC-DEPS. |

## Consequences

**Good**

- Same language and the same `contracts` package as the back end, so a contract change breaks the client build.
- Official router, store and build tool: few third-party choices to make and maintain.
- The client is a static bundle, simple to containerise and to serve with Docker Compose and Kubernetes.

**Bad**

- Copy/paste, undo/redo and auto layout are ours to write and maintain, instead of adapting paid examples.
- The canvas allows shapes the subject forbids, so the client needs a structural guard on every edit.
- The choice rests on a team vote with no recorded spike. It must be backed by the PoC before acceptance.
- Graph editors are hard to make accessible. The Builder needs extra work (keyboard alternative to drag and drop) to reach WCAG AA, with the list builder as fallback.

## Confirmation

The decision holds only if all of these pass in a PoC. Otherwise, revisit (React is the first alternative).

Results of 2026-12-15 ([#254](https://github.com/Matt4401/area/issues/254)). Test names are in `apps/web/src/__tests__/` unless another path is given.

- [x] **Builder**: build a workflow with a trigger, 4 reactions and one condition with two branches, using only the keyboard.
  Evidence: `builder.spec.ts`, "builds a trigger, 4 reactions and a two-branch condition with the keyboard only". The saved graph passes `validateStructure`, and axe finds no violation.
- [x] **Structural guard**: try to merge two branches, add a second condition, and paste a condition inside a branch; each is refused in the canvas.
  Evidence: `builder.spec.ts`, "links, unlinks and removes from the keyboard" (merge), "refuses a second condition and says why", and "undoes a typed parameter in one step, and refuses to paste a second condition". `builder-graph.spec.ts` also covers loops and refusing a copied condition.
- [x] **Copy / paste and undo**: copy two reactions, paste them, undo, redo; `{{ }}` references in the copies point to the new nodes.
  Evidence: `builder.spec.ts`, "copies two steps, pastes them, and undoes and redoes from the keyboard". The copy of the second step references the copy of the first. Undo restores the exact original graph.
- [x] **Data mapping**: insert `{{ trigger.subject }}` into a reaction field from a list of keys declared by earlier nodes.
  Evidence: `builder.spec.ts`, "inserts data from an earlier step as a chip". The test fixture's trigger declares `title`, not `subject`, so the inserted reference is `{{ trigger.title }}`.
- [x] **Catalogue**: add a field to a connector manifest; the form shows it without client changes.
  Evidence: the parameter form has one field per parameter of the manifest (`ParamField.vue`), with no connector-specific code. The `builder.spec.ts` tests render forms, including dynamic selects, only from the fixture manifests.
- [x] **Contracts**: change a type in `contracts`; the client build fails.
  Evidence: in a run of 2026-12-15, changing `workflowLayout`'s `x` from number to string made `vue-tsc` fail in `apps/web` (`flow.ts`, `builder-graph.spec.ts`). CI's `typecheck` job and the pre-push hook run it. `vite build` alone does not typecheck.
- [ ] **i18n**: switch language on registration → AREA creation; no untranslated string. **Partial.**
  What holds: every string goes through `vue-i18n`, `i18n.spec.ts` fails when English and French keys differ, and the Builder was checked by hand in French.
  What is missing: nothing fails on a raw string in a template, and no recorded run goes from registration to a saved workflow in both languages. Follow-up: add `@intlify/eslint-plugin-vue-i18n` (`no-raw-text`, `no-missing-keys`) and an end-to-end run in both languages.
- [x] **Accessibility**: automated audit reports no WCAG AA violation on the main flow pages.
  Evidence: for the Builder, axe-core in Chrome reported no violation in seven states, dark and light ([report](../accessibility.md#builder)). It found one problem, the picker's names (WCAG 2.5.3), which is fixed. The jsdom axe runs cover the app shell, sign-in, services and the Builder on every pull request. A real screen reader pass is still to do (see the report).
- [ ] **XSS**: a trigger whose subject is `<img src=x onerror=alert(1)>` is shown as plain text in the run history and in the data-mapping preview; no script runs. **Half done.**
  The data-mapping preview passes: `builder.spec.ts`, "shows markup in a parameter and in a reference as plain text", with the payload as text and as a broken reference. No `<img>` is created. The run history screen does not exist yet. Follow-up: run this check when it ships (epic #225).
- [x] **`v-html` ban**: a component using `v-html` makes CI fail.
  Evidence: `vue/no-v-html` is an error in `packages/eslint-config`, checked by its own test (`vue.test.js`). CI's lint job runs it on every package.
- [ ] **URL scheme**: a run output containing `javascript:alert(1)` as a link is not rendered as a clickable link. **Not run.**
  The client shows no run output yet. Follow-up: with the run history screen (epic #225).
- [x] **CSP**: an inline `<script>` injected through the dev tools is blocked and reported in the console.
  Evidence: the built app was served with the web image's policy (`apps/web/docker/security-headers.conf`, `script-src 'self'`). In headless Chrome, a `<script>` added to the page did not run, a `securitypolicyviolation` event fired (`script-src-elem`, `inline`), and Chrome logged "Executing inline script violates the following Content Security Policy directive". The compose smoke test checks that the web image sends the header.

## Changelog

- **2026-12-15**: PoC results recorded in [Evidence](#evidence) and [Confirmation](#confirmation): 9 of 12 checks pass, 3 are open. The status stays `proposed`. The table of features we build matches what was built (in-page clipboard, snapshots, no snap grid). Issue #254.
- **2026-12-14**: the Stack table splits state into server state (TanStack Vue Query) and local state (Pinia), and names the API client (`openapi-typescript` + `openapi-fetch`). New section [Web data layer](#web-data-layer). Issue #208.

## Related

- [ADR-0001: Service granularity](0001-service-granularity.md), [ADR-0002: Back-end framework](0002-backend-framework.md).
- Team vote: Notion, AREA › Architecture › Ranking.
- Next ADRs: Android client (Jetpack Compose), accessibility audit tooling.
- Requirements: [CLAUDE.md](https://github.com/Matt4401/area/blob/main/CLAUDE.md).
