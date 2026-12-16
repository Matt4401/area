---
status: proposed
date: 2026-11-25
decision-makers: AREA team (4 members)
supersedes: —
superseded-by: —
amends: ADR-0001 (rollout of the service list)
---

# ADR-0006: Service split for the MVP

> **Decision:** the MVP runs **one `core` service** (gateway, identity, credentials, workflow, catalog, scheduler, engine as NestJS modules) and **one microservice per connector**. `core` is split into the services of ADR-0001 later, when a need is observed.
> **Why:** it proves every inter-service contract (broker, manifests, token RPC) from day one, so the later split moves code without changing contracts, at a fraction of the infrastructure cost.

## Context

[ADR-0001](0001-service-granularity.md) targets ~12–15 services. The team wants real microservices in the MVP, because **switching to microservices later would be useless refactoring**. But building all services before a single workflow runs delays the MVP (end-to-end workflow due in week 4).

The refactoring cost of a later split does not come from the number of containers. It comes from:

1. **Contracts**: code that calls another part in-process must be rewritten to use messages.
2. **Data**: tables of different parts joined by foreign keys must be pulled apart.

## Options compared

|                                  | Full ADR-0001 list | **Core + connectors** | Monolith + one extracted service | Modular monolith |
| :------------------------------- | :----------------- | :-------------------- | :------------------------------- | :--------------- |
| Contracts proven at MVP          | 🟢 All             | 🟢 **All core ↔ connector** | 🟡 One                     | 🔴 None          |
| Data split ready                 | 🟢 Yes             | 🟢 **Yes (DB per module)** | 🟡 Partial                  | 🔴 No            |
| Infra cost before first workflow | 🔴 High            | 🟡 **Medium**         | 🟢 Low                           | 🟢 Low           |
| Refactoring to reach ADR-0001    | None               | **Move modules out**  | Extract every connector          | Everything       |

## Decision

- `core` hosts the gateway, identity, credentials, workflow, catalog, scheduler and engine as **separate NestJS modules**.
- Each connector (GitHub, Discord) is **its own service**.
- **Every exchange between `core` and connectors goes through RabbitMQ**: manifests, poll ticks, events, reaction jobs, results, token RPC.
- **Each `core` module owns its own PostgreSQL database and role** ([ADR-0004](0004-persistence.md)). No foreign key or join crosses modules.
- Inside `core`, modules call each other only through their public provider interface, never another module's repository.

### When to split `core`

Extract a module into its own service when one of these is observed:

- it needs to scale independently (likely `engine` first, then `scheduler`);
- its failure must not affect the API (e.g. `engine` crash takes the gateway down);
- SYS-K8S work requires separate replicas.

Extraction steps: move the module into a new app, replace in-process calls with the existing message patterns, point it at its own `DATABASE_URL`. Connectors do not change.

### MVP connectors

The MVP ships two connectors, one per side of our SME target ([ADR-0009](0009-target-customer.md)):

- **GitHub** (dev side, OAuth 2.0 through a GitHub App, [ADR-0023](0023-delegated-credentials.md)): we come from an IT school and target SMEs; a company with a dev team will need GitHub sooner or later. Setup: [GitHub connector](../connectors/github.md).
- **Discord** (communication, one AREA bot, OAuth 2.0 to know who manages which server): an SME needs a communication tool to receive what its workflows produce. Discord is the first choice because Microsoft Teams is too heavy for a simple MVP (Microsoft 365 tenant, app registration, admin consent). Teams or Slack can follow as a new connector without changing `core`.

**Amended 2026-12-16: users connect their Discord account.** The first version had `auth: none`: every AREA user could read and post in every server the bot was in. That held for one company on one server, not for a public deployment.

- **Chosen**: one AREA bot, plus OAuth 2.0 (`identify`, `guilds`, `bot`). The connector checks, before each poll and each REAction, that the workflow's owner manages the target server.
- **Rejected, one bot per user**: Discord itself would isolate users, but each would have to create a bot on the Developer Portal, and AREA would store bot tokens that never expire.
- **Rejected, acting as the user**: Discord gives apps no way to post or read messages as a user, and forbids automating a user account.
- **Cost**: isolation rests on our own check, so it sits in one place and refuses by default.

Actions are detected by polling (no webhooks at the MVP, see [MVP scope](../mvp.md)).

| Service | Kind     | Identifier                | What it does                                                   |
| ------- | -------- | ------------------------- | -------------------------------------------------------------- |
| GitHub  | Action   | `github.issue_opened`     | An issue is opened on a chosen repository                      |
| GitHub  | Action   | `github.pull_request_opened` | A pull request is opened on a chosen repository             |
| GitHub  | Action   | `github.workflow_run_failed` | A GitHub Actions run fails, on every branch or on one       |
| GitHub  | Action   | `github.release_published` | A release is published on a chosen repository                 |
| GitHub  | REAction | `github.create_issue`     | Create an issue (title, body, labels)                          |
| GitHub  | REAction | `github.comment`          | Comment on an issue or a pull request                          |
| GitHub  | REAction | `github.add_label`        | Add a label to an issue or a pull request                      |
| GitHub  | REAction | `github.assign`           | Assign an issue or a pull request to a member                  |
| GitHub  | REAction | `github.close_issue`      | Close an issue or a pull request, with an optional comment     |
| GitHub  | REAction | `github.request_review`   | Ask a member to review a pull request                          |
| Discord | Action   | `discord.message_posted`  | A message is posted in a channel, optionally filtered by a prefix (e.g. `!bug`); the bot's own messages are ignored |
| Discord | Action   | `discord.bot_mentioned`   | Someone mentions the AREA bot in a channel                     |
| Discord | Action   | `discord.emoji_added`     | A recent message gets a given emoji, e.g. a check mark to approve it |
| Discord | Action   | `discord.member_joined`   | Someone joins a server, read from its welcome messages         |
| Discord | REAction | `discord.send_message`    | The AREA bot posts in a channel                                |
| Discord | REAction | `discord.send_dm`         | The AREA bot sends a direct message to a member                |
| Discord | REAction | `discord.reply_to_message` | The AREA bot replies to a message                             |
| Discord | REAction | `discord.send_gif`        | The AREA bot posts a GIF, found by keyword or from a link      |
| Discord | REAction | `discord.send_rich_message` | The AREA bot posts a card (title, text, color, link, image)  |
| Discord | REAction | `discord.pin_message`     | The AREA bot pins a message                                    |

The connector manifests are the source of truth. The GitHub rows follow its manifest (updated 2026-12-15 with the nodes of #348); the Discord ones are indicative.

#### Demo workflow: issue triage

| Step      | Node                                                                                   |
| --------- | -------------------------------------------------------------------------------------- |
| Trigger   | `github.issue_opened` on the team repository                                           |
| Condition | `{{ trigger.title }}` contains `bug` **OR** `{{ trigger.labels }}` contains `bug`      |
| Bug branch | `github.add_label` `bug` → `github.assign` to the lead → `github.comment` acknowledging the report → `discord.send_message` in `#bugs` with `{{ trigger.title }}` and `{{ trigger.url }}` → `discord.send_dm` to the lead |
| Other branch | `discord.send_message` in `#general` with `{{ trigger.title }}` and `{{ trigger.url }}` |

It has a trigger, a condition and **5 reactions** on the bug branch, so it covers both the MVP requirement (≥ 2 reactions and a condition) and the final one (≥ 4 reaction nodes).

**Time saved for an SME.** Without AREA, someone has to watch the repository, read each new issue, label it, assign it, answer the reporter, then tell the team on the chat: five manual steps across two tools, repeated for every issue, and often done late. With the workflow they happen within one polling interval, with nobody watching. The dev lead only acts on what reaches them, and the rest of the company sees new issues where it already talks, without a GitHub account.

## Consequences

**Good**

- The core ↔ connector contracts are real and tested from the MVP.
- Splitting `core` later changes neither connectors nor data.
- 2 application containers plus `core`, instead of ~15, during the MVP.

**Bad**

- Inside `core`, a crash or a slow module affects the whole API until it is split.
- Module boundaries inside `core` rely on discipline and review. A lint rule on imports between modules is needed.
- Fault isolation and independent scaling (ADR-0001 drivers 1 and 2) are only partly met until the split.

## Confirmation

- [ ] Adding a third connector requires no change to `core`.
- [ ] A lint rule fails when one `core` module imports another module's repository or entity.
- [ ] No migration of a `core` module references another module's tables.
- [ ] Extracting one module (e.g. `engine`) into its own container in a branch requires no connector change.

## Related

- [ADR-0001: Service granularity](0001-service-granularity.md): target architecture; this ADR defines how it is reached.
- [ADR-0004: Persistence](0004-persistence.md).
- [MVP scope](../mvp.md).
