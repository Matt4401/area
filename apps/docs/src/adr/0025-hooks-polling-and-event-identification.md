---
status: proposed
date: 2026-12-15
decision-makers: AREA team
supersedes: —
superseded-by: —
amends: ADR-0008 (poll ticks bypass the retry queues and the dead-letter queue)
---

# ADR-0025: Hooks, polling and event identification

> **Decision:** a global sweep in `core`'s `scheduler` publishes one poll tick per due row of a `poll_schedule` table. `connector-kit` polls from an opaque cursor that each Action owns, under a row lock, and identifies each event with a key that each Action builds. Duplicates are rejected twice: by `trigger_events (trigger_id, event_key)` in the connector and by `runs (workflow_id, event_key)` in `core`.
> **Why:** the enabled triggers live in one queryable table, a restart replays nothing and loses nothing, disabling a workflow stops it within one tick, and an event starts exactly one run even when a message is delivered twice.

## Context

Hooks detect Actions and start workflows with no client open, and must never treat the same occurrence as a new event ([requirements](../requirements.md#hooks), epic #32). The subject leaves event identification, scheduling and persistence to us, and asks us to document them.

Constraints already decided:

- Hooks poll at the MVP. Webhooks need a public URL that a local Compose stack does not have ([MVP](../mvp.md#hooks)).
- `scheduler` is a module of `core`, and each connector is its own service with its own database ([ADR-0006](0006-mvp-service-split.md)). Every exchange goes through RabbitMQ. Events and results are published through an outbox, so they are delivered **at least once** ([ADR-0008](0008-message-broker.md)).
- A run is created when a trigger event is accepted, and `(workflow_id, event_key)` is unique on runs ([ADR-0024](0024-run-model.md)).
- Connectors get access tokens through the token RPC, which answers `revoked` when the user must reconnect ([ADR-0023](0023-delegated-credentials.md)).
- An MVP workflow has exactly one trigger, so the trigger id is the workflow id (#288).

## Decision drivers

1. **Disabling stops firing** (weight 3): a disabled workflow gets no new run.
2. **Restarts lose and replay nothing** (weight 3): restarting `core` or a connector neither drops a trigger nor fires an event twice or in a burst.
3. **One source of truth for enabled triggers** (weight 3): one place says which triggers are polled and when.
4. **Load spread and rate limits** (weight 2): polls stay within the providers' limits (GitHub allows 5,000 requests per hour per user token).
5. **Observability** (weight 2): someone running AREA can see which triggers are due and whether the scheduler is alive (SYS-HEALTH).
6. **Moving parts** (weight 1): code and infrastructure we add.

Event identification and deduplication are the same in every option below (they live in `connector-kit`). The options differ in **who decides when a trigger is polled**.

## Options compared

|                    | **Core sweep over `poll_schedule`** | Timers in each connector | Self-rescheduling tick messages |
| :----------------- | :---------------------------------- | :----------------------- | :------------------------------ |
| What it is         | **A periodic job in `scheduler` claims due rows and publishes one tick each** | Each connector learns the enabled triggers (event or RPC) and runs its own timers | After each poll, the tick is republished to a delay queue (message TTL) that routes it back |
| Where the schedule lives | **A `core` table** | Memory of each connector, rebuilt at startup | The messages in flight |

### Weighted decision matrix

Scores go from 1 (poor) to 5 (best). Weights come from the decision drivers: **3** = must-have, **2** = important, **1** = nice to have. **Total = Σ (weight × score)**. The last row recomputes with every weight at 1, to check the result does not depend on the weights we chose.

| Criterion | Weight | 1 means | 3 means | 5 means |
| :-- | :-: | :-- | :-- | :-- |
| 1. Disabling stops firing | 3 | A trigger can keep firing until someone intervenes | Stops once a sync message arrives; a lost message keeps it firing | Stops within one tick, with no message to deliver |
| 2. Restarts lose and replay nothing | 3 | One lost message stops a trigger for good | Nothing is lost, but a restart fires every trigger at once | Nothing is lost and each overdue trigger gets exactly one tick |
| 3. One source of truth | 3 | The schedule only exists in messages in flight | Copied in each connector and kept in sync | One table, queried with SQL |
| 4. Load spread and rate limits | 2 | Every trigger polls at the same second | A fixed interval with jitter | Adapts to each token's remaining quota |
| 5. Observability | 2 | Only queue depth is visible | Spread over the connectors' logs | One query lists due triggers, and a health check covers the job |
| 6. Moving parts | 1 | New queues per connector and a sync protocol | New code in every connector | One table and one job in an existing module |

| Criterion                          | Weight | **Core sweep** | Connector timers | Tick messages |
| :--------------------------------- | :----: | :------------: | :--------------: | :-----------: |
| 1. Disabling stops firing          | 3      | **5**          | 3                | 2             |
| 2. Restarts lose and replay nothing | 3      | **5**          | 3                | 1             |
| 3. One source of truth             | 3      | **5**          | 2                | 1             |
| 4. Load spread and rate limits     | 2      | **4**          | 5                | 3             |
| 5. Observability                   | 2      | **5**          | 2                | 2             |
| 6. Moving parts                    | 1      | **4**          | 2                | 3             |
| **Weighted total** (max 70)        |        | **67**         | 40               | 25            |
| Equal weights (max 30)             |        | **28**         | 17               | 12            |

Score notes:

- **Disabling stops firing**: the next sweep deletes the row of a disabled workflow, so at most one tick that is already published remains, and `expiresAt` drops it. Connector timers depend on a disable message reaching the connector. A self-rescheduling tick keeps looping unless every poll checks the workflow's state in `core`.
- **Restarts**: the sweep's state is in PostgreSQL and an overdue row gets one tick. Connector timers rebuilt at startup all fire at once. A tick that is dropped (expired, dead-lettered, poison message) silently ends that trigger's loop.
- **One source of truth**: connector timers copy the list of enabled triggers into every connector. The tick loop has no list at all.
- **Load spread**: a connector could read the provider's quota headers and slow down per token. The sweep adds jitter but uses a fixed interval (not tested here).
- **Observability**: `poll_schedule` is one query, and `scheduler` already has a health check (SYS-HEALTH, #294).

**Limit of this result**: the core sweep leads connector timers by 27 points, on the three must-haves. No change of a single weight between 3 and 1 flips the result. Raising load spread to 3 still gives 71 to 45. Equal weights agree (28 to 17).

## Decision

### Scheduling

- `workflow` stores `enabled_at` on each workflow. It is set to now on every enable and on every save of an enabled workflow that changes the trigger node (Action or parameters), and cleared on disable.
- `scheduler` keeps a `poll_schedule` table (`workflow_id`, `next_poll_at`, `enabled_at`) in its own database. Each sweep first reconciles it with the enabled triggers that `workflow` exposes through `WorkflowReader`: a new trigger gets a row, a disabled or deleted one loses it, and a newer `enabled_at` is copied over. Reconciling, instead of calling the scheduler on enable and disable, keeps `workflow` free of a dependency on `scheduler` and repairs any drift between the two databases on the next sweep.
- A global sweep claims due rows with `FOR UPDATE SKIP LOCKED` and publishes **one** tick per row, even when the row is overdue by several intervals. It then sets `next_poll_at = now + interval + jitter`. The jitter is small and random and spreads the load after a restart or a bulk enable. A trigger whose connector the catalog marks unavailable (three missed heartbeats, ADR-0020) gets no tick, so ticks do not pile up in a queue nobody consumes.
- The interval is `pollIntervalSeconds`, declared per Action in the manifest. The contract enforces a minimum of **30 s**. There is no per-workflow override at the MVP.
- The trigger id is the workflow id (#288). A registry filled on enable replaces this rule when a workflow can hold several triggers.

### Poll ticks

- A tick (`poll.tick.v1`) carries the trigger id, user id, Action, parameters, `enabledAt` and `expiresAt`, and never a token.
- `expiresAt` is about one interval after publishing. The connector drops a tick past it without polling, so a stale tick is not replayed after an outage. It is a payload field, not a broker TTL: the work queue's policy dead-letters expired messages (ADR-0008), and ticks must not reach the DLQ.
- **Ticks bypass the retry queues and the dead-letter queue** (this amends ADR-0008). A failed poll is acked with the cursor unchanged, and the next tick is the retry. A dead-lettered tick would have no value: by the time someone replays it, a newer tick has already done its work.

### Polling in the connector

`connector-kit` owns two tables in the connector's database, `trigger_cursors` and `trigger_events`, and a `handlePollTick` helper:

1. **Lock**: `SELECT … FOR UPDATE SKIP LOCKED` on the trigger's cursor row. If the row is locked, a poll is already running, and the tick is acked and dropped.
2. **Reset**: if the tick's `enabledAt` is newer than the stored one, the cursor restarts from `enabledAt`. Events from before the enable, or from the period when the workflow was disabled, never fire.
3. **Token**: the connector asks the token RPC. On `revoked` or `not_connected` it skips the poll without calling the API and keeps the cursor, so reconnecting resumes from it.
4. **Poll**: the Action's poll function receives the cursor and returns events and the next cursor. It uses conditional requests (ETag) where the API supports them, and filters out items created before `enabledAt`.
5. **Burst cap**: at most N events per tick (config), oldest first. The cursor moves only past what was emitted, and the next ticks emit the rest.
6. **Commit**: one transaction inserts the keys into `trigger_events` with `ON CONFLICT DO NOTHING`, writes an `event.detected` outbox row for each new key, and stores the next cursor.

On a transient error or a 429 the cursor stays unchanged, and ticks are skipped until `Retry-After`. On a 401 from the provider, the connector publishes `credential.rejected.v1` (user id and service, never a token), and `credentials` marks the connection `revoked` (#307).

### Event identification

- The **cursor** is an opaque JSON value owned by each Action: a timestamp, the last id, a page token or an ETag, whatever its API pages by. The kit stores it, locks it and resets it without reading it.
- The **event key** comes from a function each Action declares:
  - an Action about a created object uses the object's immutable id (the issue `id` for GitHub, not its number);
  - an Action about a change uses the object id plus its version or `updated_at`, or the provider's event id when there is one.
- Keys older than about 30 days are pruned. The cursor has moved past them by then, so they cannot come back.

### Deduplication on two layers

| Layer | Constraint | Protects against |
| :-- | :-- | :-- |
| Connector | `trigger_events (trigger_id, event_key)` unique | A replayed poll, a reset or a restart detecting the same event again |
| `core` | `runs (workflow_id, event_key)` unique (ADR-0024) | The outbox delivering one `event.detected` twice |

## Security

| Aspect              | Content |
| ------------------- | ------- |
| Attack surface      | No new entry point from outside: polling is outbound only, and no webhook endpoint is exposed. One new message, `credential.rejected.v1`, from connectors to `credentials`. |
| What we get         | Ticks and events carry no token (ADR-0008). The 30 s minimum and the burst cap bound how often one workflow calls a provider and how many runs one tick creates. |
| What we must do     | `credentials` accepts `credential.rejected.v1` only for the service of the connector that sent it (one RabbitMQ user per connector, ADR-0008). Trigger parameters are validated against the manifest before they go in a tick. Pruning keeps `trigger_events` bounded. |
| Residual risks      | A user with many workflows on one token can still exhaust the GitHub quota: polls then fail until `Retry-After`, and no event is lost. A compromised connector can mark its own service's connections `revoked` (denial of service, no data leak). Event keys trust the provider's ids. |
| Related features    | SYS-HEALTH (scheduler check), ENG-RETRY (no retry for ticks), SEC-CRYPTO (no token in messages) |

## Consequences

- Good: a workflow fires with every client closed, and an event starts one run even after a restart or a duplicated message.
- Good: a new connector gets scheduling, cursors and deduplication from `connector-kit`. It writes a poll function and a key function per Action, and declares an interval.
- Good: disabling, re-enabling and editing a trigger behave as users expect. Nothing from the disabled period fires.
- Bad: events that happen while a workflow is disabled are lost by design. Users who want them have no option at the MVP.
- Bad: detection lags by up to one interval plus jitter, at least 30 s. Webhooks would remove this and are left for after the MVP.
- Bad: the sweep runs in `core`. If `core` is down, no trigger is polled, and the scheduler health check reports it.
- Neutral: when a workflow can hold several triggers, the rule trigger id = workflow id becomes a registry (#288), and `poll_schedule` is then keyed by trigger id.

## Confirmation

This ADR moves to `accepted` when the scenarios of #306 pass in the engine acceptance job:

- [ ] A workflow fires with no client connected.
- [ ] One event gives exactly one run, including after a connector restart and when `event.detected` is delivered twice.
- [ ] A disabled workflow gets no run, and after a re-enable events from the disabled period give no run.
- [ ] An event for an unknown trigger id creates no run.
- [ ] A revoked connection gives no run and no API call, and the workflow fires again after a reconnect.
