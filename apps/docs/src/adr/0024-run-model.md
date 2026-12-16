---
status: proposed
date: 2026-12-14
decision-makers: AREA team
supersedes: —
superseded-by: —
---

# ADR-0024: Run model

> **Decision:** a run is **one execution record with an `attempt` counter**: a re-run adds an attempt to the same run, node results are keyed `(run_id, attempt, node_id)`, the run points at an **immutable workflow version**, and **the engine owns retries** and writes one result per try.
> **Why:** one run keeps the whole history of an execution readable, lets a re-run of the failed part reuse recorded outputs without copying, and gives every job a key that tells a deliberate re-run from a broker redelivery.

## Context

[ADR-0022](0022-workflow-model.md) fixes what a workflow is. This ADR fixes what happens when one **runs**: what is stored, what a re-run does, how failures are recorded, and how long it all lives. The contracts, the tables, the engine ([#31](https://github.com/Matt4401/area/issues/31)), the connectors and the run history and inspection API all depend on it, so it is written down before code lands (issue #216). [MVP scope](../mvp.md) had a first failure table and the job key `run_id + node_id`; this ADR completes the table and amends the key.

## Decision drivers

1. **History stays readable**: every attempt of an execution is visible in one place.
2. **A re-run of the failed part reuses recorded outputs** without copying them.
3. **No duplicated side effects**: the job key separates a redelivery (ignored) from a deliberate re-run (executed).
4. **Few changes to what already exists**: keys, messages and tables of the MVP.
5. **One live attempt per run** is checked on one row.

## Options compared

How a re-run relates to the run it repeats drives the keys, the tables and the inspection API.

- **Attempt counter** (chosen): a run has an `attempt` counter; a re-run adds an attempt to the same run (GitHub Actions model). Results are keyed `(run_id, attempt, node_id)`.
- **New run with `rerunOf`**: a re-run is a new run that links to the run it repeats (n8n, Zapier).
- **Overwrite in place** (keep the MVP key `run_id + node_id`): a re-run rewrites the run's rows.

### Weighted decision matrix

Scores go from 1 (poor) to 5 (best). Weights come from the decision drivers: **3** = must-have, **2** = important, **1** = nice to have. **Total = Σ (weight × score)**. The last row recomputes with every weight at 1, to check the result does not depend on the weights we chose.

| Criterion | Weight | 1 means | 3 means | 5 means |
| :-- | :-: | :-- | :-- | :-- |
| 1. History stays readable | 3 | The earlier attempt is lost when a re-run starts | Attempts are separate runs, joined by following links | All attempts are rows of one run |
| 2. Reuse of recorded outputs | 3 | Outputs must be copied into the new record | Outputs are copied or reached through a chain of links | Outputs are read in place, nothing copied |
| 3. No duplicated side effects | 3 | A re-run job has the same key as the first one, so a connector ignores it | The key needs an extra field to tell them apart | A re-run job has a new key, a redelivery keeps its key |
| 4. Few changes to the MVP | 2 | Keys and tables of the MVP change and a new link table is added | One key and the result rows change | Nothing existing changes |
| 5. One live attempt checked on one row | 1 | The check walks links between records | The check reads the latest linked record | The check reads one row |

| Criterion | Weight | **Attempt counter** | New run + `rerunOf` | Overwrite in place |
| :-- | :-: | :-: | :-: | :-: |
| 1. History stays readable | 3 | **5** | 3 | 1 |
| 2. Reuse of recorded outputs | 3 | **5** | 2 | 5 |
| 3. No duplicated side effects | 3 | **5** | 5 | 1 |
| 4. Few changes to the MVP | 2 | **3** | 5 | 5 |
| 5. One live attempt on one row | 1 | **5** | 3 | 5 |
| **Weighted total** (max 60) | | **56** | 43 | 36 |
| Equal weights (max 25) | | **23** | 18 | 17 |

Score notes:

- **History stays readable**: with an overwrite the failed attempt disappears as soon as the re-run starts; with `rerunOf` the attempts of one execution are separate runs that a client joins.
- **Reuse of recorded outputs**: with `rerunOf` the new run must copy the outputs of the succeeded nodes, or read them through the link; an attempt reads them in place.
- **No duplicated side effects**: with an overwrite, a connector that already completed `run_id + node_id` ignores the re-run job, so re-run all would replay nothing; the other two give a re-run a new key.

**Limit of this result**: the attempt counter leads `rerunOf` by 13 points, resting on history, reuse and idempotency. Lowering any single weight from 3 to 1 keeps it first (46 against 39 at best for `rerunOf`). Equal weights agree, 23 to 18. The cost is the amended job key and an `attempt` column on every result row and job message.

## Decision

### Run and attempt

- A **run** is created when a trigger event is accepted (`(trigger_id, event_key)` stays unique, [MVP scope](../mvp.md)). It holds `workflow_id`, `version`, the stored trigger payload, a `status`, the current `attempt` (starting at 1), and timestamps.
- A **node result** exists once per `(run_id, attempt, node_id)`.
- The **job idempotency key** becomes `run_id + attempt + node_id`, plus `try` on the connector side (see [Connector idempotency](#connector-idempotency)). A broker redelivery keeps its key and is not executed again; a re-run has a new `attempt`, and a retry a new `try`, so they execute. This amends `run_id + node_id` of [MVP scope](../mvp.md).
- **One live attempt per run.** A re-run is accepted only when the run is `succeeded` or `failed`; otherwise the API answers `409`.
- A result whose `attempt` is lower than the run's current attempt (or whose node is already final) is **ignored and logged**, then acknowledged. It never changes the current attempt.

### Graph reference

A run references `workflow_id + version`. An immutable `workflow_versions(workflow_id, version, graph)` row is written **lazily**, by an idempotent insert, when the first run starts on a version. Every run of that version, and every re-run, reads the same graph.

Alternatives considered: a graph snapshot copied into every run (self-contained, but JSONB duplicated per run and one more thing to purge), and always the current graph (history would show a graph the run never executed, and re-run failed could resume on a graph that no longer matches the recorded outputs).

### Statuses

| Level | Statuses |
| :-- | :-- |
| Run | `running`, `succeeded`, `failed` |
| Node | `pending`, `running`, `succeeded`, `failed`, `skipped`, `canceled` |

- `skipped`: the node is on the **untaken branch** of a condition. When a condition resolves, the engine writes a `skipped` result for every node of that branch, with `skippedBy` set to the condition's id.
- `canceled`: the node **never ran because an earlier node failed**. The engine writes it when the run ends `failed`, with `skippedBy` set to the failed node's id.
- An empty branch writes nothing and ends the run `succeeded`.
- `canceled` here is not user cancel, which is left for the Final and will need its own name.
- A node the walk has not reached has **no row**, and no row means `pending`. Rows exist once a node is running, ended, `skipped` or `canceled`, so the engine writes nothing up front and a crashed walk leaves no holes to repair. The run history API fills the missing nodes from the version's graph.

### Node result

A result holds, per `(run_id, attempt, node_id)`:

| Field | Content |
| :-- | :-- |
| `status` | One of the node statuses above |
| `input` | The resolved input (parameters after `{{ }}` substitution; a bare reference keeps its native type, `str()` and surrounding text give strings) |
| `output` | The published keys |
| `decision` | For a condition: the `join`, every rule (all are evaluated, there is no short-circuit) with the expected value, the actual value and whether it matched, and the branch taken (`null` when a rule failed) |
| `error` | `code`, `message`, `retryable` |
| `tries[]` | Per try: number, start, duration, error code, delay before the next try |
| `deadLettered` | `true` when the job went to the dead-letter queue |
| `skippedBy` | The node that caused `skipped` or `canceled` |
| `logs[]` | Log lines of the node |
| timestamps | `startedAt`, `finishedAt` |

### Connector idempotency

- A connector keeps one `job_results` row per `(run_id, attempt, node_id, try)`. The row is committed as `running` **before** the third-party call, then updated to `done` with the result message, which goes through the outbox in the same transaction.
- A redelivery of a `done` job is not executed: its stored result is published again (new message id; core ignores a duplicate try). A redelivery that finds the row still `running` means the connector restarted during the call. It is not executed either, since the effect may have happened: the connector reports a failed, non-retryable `interrupted` result. The guarantee is at-most-once on the third-party side; the user may see a failure, never a duplicate message.
- The connector acks after processing and always answers with a `job.result` instead of throwing, since the engine owns the retry decision.
- A third-party error is classified into the result's `code` and `retryable`: timeouts, network errors, HTTP 408, 425, 429 and 5xx are retryable; other 4xx and unknown errors are not. Only a code and a fixed message leave the connector, never a third-party body. `job_results` rows are deleted after 7 days.

### Retries

- **One result message per try.** The job and its result carry a `try` number (from 1). The connector reports each try with when it began, how long it took, and, on failure, the error code and whether the error is retryable. A failed try does not count as completed, so the republished job (same key, next `try`) executes.
- **The engine owns the retry decision.** For a retryable error it republishes the job to the connector's retry queue ([ADR-0008](0008-message-broker.md), TTL per try, 3 retries with exponential backoff). After the last try it publishes the job to the dead-letter queue, sets `deadLettered`, and marks the node `failed`. The node stays `running` while a retry is pending. Both go through the engine's outbox, in the transaction that records the try. The job is sent again as first published (new message id, next `try`), read back from the outbox row, because the stored `input` is a redacted copy.
- A **node timeout** (from configuration) is planned, not built yet: it fails the try with a retryable `timeout` error, so a hung connector never leaves a run `running` forever.
- A deterministic error (`missing_key`, `type_mismatch`, a schema error) or a connector error with `retryable: false` is **not retried**: the node fails at once, and it is not dead-lettered (the dead-letter queue holds exhausted retries only).
- A result that does not fit the run is ignored and logged: another attempt, a run or node that already ended, or a `try` other than the next one expected.
- Each try belongs to the node's `tries[]`; the retry policy is fixed in the MVP and moves to configuration in the Final. The retry count and delays are the broker's `BROKER_RETRY_DELAYS_MS`, which core reads too, so the delay it records is the TTL the retry queue applies.

Alternatives considered: one final result carrying `tries[]` (a simpler engine, but a node shows `running` for the whole backoff and a live view needs a second message), and the engine keeping its own retry timers (needs persistence so a restart loses no retry, which the broker already does).

### Failure semantics

This completes the table of [MVP scope](../mvp.md).

| Situation | Behaviour |
| :-- | :-- |
| Transient error (5xx, timeout, rate limit) | Retried up to 3 times with exponential backoff, by the engine |
| Retries exhausted | Node `failed`, job dead-lettered, following nodes `canceled`, run `failed` |
| `missing_key` (a declared key with no value in the run context; `null` is a value) | Node `failed` at once, no retry; the error lists every missing node and key. `is_null`, `not_null`, `empty` and `not_empty` read an absent key as `null` and never raise it |
| Rule compares incompatible types (for example `gt` on a string or `contains` on a number; no coercion, and `eq` between different types is simply false) | The condition node fails with `type_mismatch`, no retry, even if another rule already decides the outcome; the `decision` lists every rule with its actual value and, for the failing ones, an `error`; its `branch` is `null`; run `failed` |
| Connector restarts during a job | The job is redelivered (acknowledged after processing) and ignored if its key already completed |
| Engine restarts during a run | Run and results are in the database; redelivered results are idempotent on `(run_id, attempt, node_id, try)` |
| Empty branch | Run `succeeded` |
| Result of an older attempt | Ignored and logged |
| Node hangs | Timeout, handled as a transient error |

### Payloads and redaction

- A value above **64 KB** is truncated **in the stored copy only**: the stored value becomes the wrapper `{ value, truncated, sizeBytes }` with `truncated: true` and `value` left out (every stored payload uses this wrapper, with `truncated: false` and its `value` when small). The live run keeps passing the full value between nodes. A truncated output cannot be reused by re-run failed (below).
- **Access tokens never appear** in stored payloads ([ADR-0008](0008-message-broker.md)). Redaction happens **at write time**, before `input`, `output`, `decision`, `error` and `logs` are stored, with two rules together: keys that the catalogue marks `sensitive` ([ADR-0020](0020-service-catalogue-and-about-json.md)), and a key denylist (`token`, `authorization`, `secret`, `password`, …) at any depth as a safety net. A redacted value is replaced by `[redacted]`.

### Retention

- **Payloads** (`input`, `output`, `logs`, and the stored trigger payload) are purged after **14 days**; **run summaries** (status, timestamps, node statuses, `error`, `tries[]`) after **90 days**. Both are in configuration: `RUN_PAYLOAD_RETENTION_DAYS` (default 14) and `RUN_RETENTION_DAYS` (default 90); core refuses to start if the first exceeds the second.
- Both delays count from the end of the run (`finished_at`); a run still running is never purged.
- The purge is an hourly job of the `scheduler` module that calls a service the `engine` module exports, so the SQL stays behind the module boundary. It works in batches and is idempotent, so it may run in every core instance.
- Purging nulls `input`, `output` and `logs` of each node result and the run's `trigger`, and sets `purged_at` on both rows, so the API can tell a purged payload from one that was never stored. Status, timings, `error` and `tries[]` stay.
- After 90 days the run is deleted with its attempts, node results and tries, then every `workflow_versions` row no run references. The run's start transaction locks the version row (a no-op `ON CONFLICT DO UPDATE`) and the purge skips locked rows, so a version is never deleted under a run that is starting.
- A purged run keeps its summary and cannot be replayed.

### Re-run

- **Re-run all** starts a new attempt from the first node and replays the **stored trigger payload**.
- **Re-run failed** starts a new attempt at the failed node and reuses the recorded outputs of the nodes that succeeded.
- Both run on the **original version** by default. Re-run all accepts `useCurrentVersion`, which runs the workflow's latest `valid` version instead; re-run failed refuses it, since the recorded outputs belong to the version that failed. Each attempt stores the version it runs (`run_attempts.version`), and the walk reads that version's graph.
- Re-run failed **copies** the ended rows of the nodes that succeeded or were skipped into the new attempt, then resumes at the failed node. A copy keeps the original timestamps, so the new attempt reads its context from its own rows and its canvas shows what was reused; no reused reaction is sent again.
- A per-attempt `debug` flag records verbose, token-free log lines in each node's `logs` (amended by epic #225, see below).
- If the trigger payload (re-run all) or a needed output (re-run failed) was purged or truncated, the API **refuses** with a dedicated problem code that names the missing item (`run.payload_unavailable`). It never runs with data it does not have.
- A re-run is **independent of the dead-letter queue** in the MVP: it makes new jobs with a new key and leaves the earlier dead-letter entry untouched until it expires.

### Left for the Final

SSE live updates, manual run with a user-supplied payload, re-run from a chosen node, user cancel, dead-letter inspection and replay, retry policy in configuration.

> **Amendment (2026-12-16, epic #225):** `useCurrentVersion` and the `debug` flag moved from the Final to the run history epic, whose issues (#229, #230) scope them. Re-run failed copies the reused rows into the new attempt rather than reading them across attempts: the walk and the run detail read one attempt only, which keeps both simple.

## Implementation

The `engine` module owns the tables (`engine.schema.ts`); no other module imports them ([ADR-0006](0006-mvp-service-split.md)).

- `workflow_versions(workflow_id, version, graph)`, written by `createRun` with an idempotent insert and never updated. `runs` references it.
- `runs` carries `user_id` (copied at creation, for ownership checks) and a unique `(workflow_id, event_key)`. `run_attempts(run_id, attempt)` holds one row per attempt, with its `mode` (`initial`, `all`, `failed`), the `version` it runs and its `debug` flag. The purge keeps a version that any attempt references.
- `node_results` is keyed `(run_id, attempt, node_id)`; `node_tries` adds `try`, so a redelivered result hits the key. A result already `succeeded`, `failed`, `skipped` or `canceled` is not rewritten.
- `input`, `output` and the trigger are stored as the `{ value, truncated, sizeBytes }` wrapper, cut per field above `RUN_VALUE_MAX_BYTES` (default 65536, bytes of JSON). `decision`, `error` and `logs` are redacted but not cut.
- A result resumes the walk in the transaction of its message (inbox, the node's end, the next jobs). The context for the next node is rebuilt from the stored outputs of the attempt, so a redacted key or a truncated output is missing there and a node using it fails with `missing_key`.
- The graph comes from `WorkflowReader.current(workflowId)`, which returns the owner, version and graph together; the workflow module keeps only the current graph.

## Security

| Aspect              | Content |
| ------------------- | ------- |
| Attack surface      | Stored payloads copy third-party data, and the run API returns them. A re-run endpoint can start real actions in a user's accounts. |
| What we get         | Redaction at write time keeps tokens out of storage and logs; payloads expire after 14 days; a re-run needs the owner's session and runs on the stored version. |
| What we must do     | Check ownership before every run read and re-run (another user's run answers `404`); keep the `sensitive` marker and the denylist in the engine's write path, with a test; bound the size of a stored value; read retention from configuration. |
| Residual risks      | A secret in a free-text field that is neither marked nor on the denylist is stored for 14 days. Third-party data in a payload is personal data until it is purged. A re-run repeats real side effects. |
| Related features    | SEC-GDPR, SEC-CRYPTO, ENG-RETRY, ENG-ASYNC |

## Consequences

- Every result row and job message carries `attempt` and `try`, and connectors dedupe on `run_id + attempt + node_id`.
- [ADR-0008](0008-message-broker.md) says the connector retries; here the engine decides and republishes to the retry queues, so the retry queues are written by the engine. An amendment note is added there.
- The catalogue manifest gains a `sensitive` marker on output keys ([ADR-0020](0020-service-catalogue-and-about-json.md)).
- A run writes a row for every node the walk reaches, plus `skipped` and `canceled` ones; a node without a row is `pending`, which the run history API derives from the version's graph ([#228](https://github.com/Matt4401/area/issues/228)).
- The engine reads `triggerId` of a detected event as the workflow id, since an MVP workflow has one trigger. Several triggers per workflow need a mapping ([#288](https://github.com/Matt4401/area/issues/288)).
- The engine redacts with the key denylist only until the catalogue's `sensitive` keys are wired in ([#289](https://github.com/Matt4401/area/issues/289)).
- A re-run of a purged run is refused, so retention bounds how long a failure can be replayed.
- The dead-letter queue and re-run stay independent, so a replayed dead letter in the Final must reconcile with the run's attempts.

## Confirmation

- [ ] A redelivered job (same `run_id + attempt + node_id`) is ignored, and a re-run (new attempt) executes.
- [ ] A re-run requested while an attempt is `running` answers `409`.
- [ ] A reaction failing with 503 is retried 3 times by the engine, then the node is `failed`, `deadLettered` is set and the later nodes are `canceled`.
- [ ] A condition on an untaken branch leaves `skipped` results with `skippedBy` set to the condition.
- [ ] A value above 64 KB is stored truncated and the next node still receives it whole; re-run failed on it is refused.
- [ ] A payload with a `token` key, or a key marked `sensitive`, is stored as `[redacted]`.
- [ ] After the retention delay payloads are gone and summaries stay; after 90 days the summary is gone.
