# Run history and re-run

Every time a workflow's trigger fires, AREA records a **run**: what triggered it, what each node received, produced and decided, and where it failed. This page explains how to read a run, what a re-run does and what it can repeat, how debug logging works, and how long the data is kept. The rules come from [ADR-0024](adr/0024-run-model.md).

## Runs and attempts

A run starts when a trigger event is accepted. One event never starts two runs.

A run has one or more **attempts**. The first one comes from the trigger event. Each re-run adds an attempt to the same run, so the whole history of one execution stays in one place, like the attempts of a GitHub Actions run. Earlier attempts never change, and you can still open them.

| Attempt mode | How it started                   |
| :----------- | :------------------------------- |
| `initial`    | The trigger event                |
| `all`        | A re-run of every node           |
| `failed`     | A re-run of the failed part only |

Each attempt records the **workflow version** it ran. A run shows the graph of that version, not the workflow as it is now, so the canvas always matches what ran.

## Statuses

A run, and each of its attempts, is `running`, `succeeded` or `failed`. The run's status is the status of its latest attempt.

Each node of an attempt has one status:

| Status      | Meaning                                                                             |
| :---------- | :---------------------------------------------------------------------------------- |
| `pending`   | The run has not reached the node yet                                                |
| `running`   | The node is running, or waiting for a retry                                         |
| `succeeded` | The node ran and published its output                                               |
| `failed`    | The node failed; its `error` says why                                               |
| `skipped`   | The node is on the branch a condition did not take; `skippedBy` names the condition |
| `canceled`  | The node never ran because an earlier node failed; `skippedBy` names that node      |

`canceled` does not mean a user canceled the run: user cancel does not exist yet.

### What a failure looks like

| Situation                                                        | What you see                                                                                                            |
| :--------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| The service is down, times out or rate limits us                 | The node stays `running` while the engine retries it up to 3 times, with growing delays. Every try is listed in `tries` |
| Retries are exhausted                                            | The node is `failed` with `deadLettered: true`, the following nodes are `canceled`, the run is `failed`                 |
| The service refuses the request (a 4xx other than 408, 425, 429) | The node fails at once, with no retry                                                                                   |
| A `{{ }}` reference has no value                                 | The node fails at once with `missing_key`; the error lists every missing reference                                      |
| A condition compares incompatible types                          | The condition fails with `type_mismatch`; its decision shows each rule with its actual value                            |

## Reading a run

The API serves a run in three steps, from cheap to detailed. The web Builder uses the same calls.

| Call                                | Returns                                                                                                                                                                                                                               |
| :---------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/workflows/{id}/runs`      | The runs of a workflow, newest first, 20 per page by default. Status, attempt, version, trigger, times and error code only: no payload. Filter with `?status=failed`; page with `?cursor=` set to the previous `nextCursor`           |
| `GET /api/runs/{id}`                | The run, its attempts, the graph that ran, and every node with its status, timings, error, number of tries and the branch a condition took. Still no payload, so a client can poll it every 1 to 2 seconds while the run is `running` |
| `GET /api/runs/{id}/nodes/{nodeId}` | One node in full: its resolved input, its output, the decision of a condition with each rule (expected value, actual value, matched or not), the error, every try, and the logs                                                       |

Both run calls take `?attempt=N` to open an earlier attempt; without it they show the latest one. Another user's workflow or run answers `404`, the same as one that does not exist.

### Stored values

- A stored input or output is a wrapper `{ value, truncated, sizeBytes }`. A value larger than 64 KB keeps only its size (`truncated: true`). The run itself still passed the whole value between nodes.
- Keys that look like secrets (`token`, `authorization`, `secret`, `password`, `api_key`, `cookie`, at any depth) are stored as `[redacted]`. Access tokens never appear in a run.
- A **purged** value is `null` with `purgedAt` set. A `null` value with `purgedAt: null` was never stored, for example the output of a node that failed.

## Re-run

`POST /api/runs/{id}/rerun` starts the next attempt of a run that has ended. It answers `202` with the new attempt number. Poll `GET /api/runs/{id}` until the attempt ends.

```json
{ "mode": "failed", "debug": true }
```

| Mode     | What it does                                                                                  | What it can repeat                                                                    |
| :------- | :-------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------ |
| `all`    | Replays the stored trigger payload through every node                                         | **Every side effect of the workflow**: messages, comments and labels are sent again   |
| `failed` | Keeps the results of the nodes that succeeded or were skipped, and resumes at the failed node | Only the failed node and the nodes after it. A succeeded reaction is never sent again |

::: warning Re-run all repeats side effects
Re-run all runs every reaction again. If the first attempt already posted a Discord message or commented on an issue, the second one posts and comments again. When only part of a run failed, use re-run failed.
:::

Options:

- `useCurrentVersion: true` (only with `all`) runs the workflow's latest **valid** version instead of the one the run started on. Use it after fixing the workflow. Re-run failed refuses it, because the outputs it reuses belong to the version that failed.
- `debug: true` records detailed logs for this attempt (see below).

A re-run is refused, with nothing started, when:

| Code                       | Status | Why                                                                                                                                      |
| :------------------------- | :----: | :--------------------------------------------------------------------------------------------------------------------------------------- |
| `run_running`              |  409   | The latest attempt has not ended                                                                                                         |
| `run_nothing_failed`       |  409   | Re-run failed on a run that succeeded                                                                                                    |
| `run_payload_unavailable`  |  409   | The trigger payload (re-run all) or an output it reuses (re-run failed) was purged or was too large to store. The run cannot be replayed |
| `rerun_option_not_allowed` |  422   | `useCurrentVersion` with `mode: failed`                                                                                                  |
| `workflow_not_runnable`    |  422   | `useCurrentVersion`, but the workflow was deleted or its current version is a draft                                                      |

Re-run all replays the **stored** trigger payload. A key stored as `[redacted]` is not replayed, so a node that reads it fails with `missing_key` rather than sending `[redacted]` to a service.

## Debug logging

A re-run with `debug: true` records detailed, token-free log lines in each node's `logs`. A normal attempt records none.

| From                              | Lines                                                                                                                                                                                          |
| :-------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine                            | How each `{{ }}` parameter resolved, the job sent and its queue, every rule of a condition with its actual value and the branch taken, and each failed try with its retry delay or dead letter |
| Connector (prefixed `connector:`) | The reaction and try, each call to the service (method, host and path, never the query string) with its HTTP status and duration, and the outcome                                              |

Logs never contain a credential. Values are redacted by key first, then every line is scrubbed of anything shaped like one: `Bearer …` and `Bot …` values, query or JSON fields named like a secret, and JSON Web Tokens. A line is cut at 500 characters and a node keeps at most 100 lines. Logs are purged with the payloads.

## Retention

| Data                                                     | Kept for                                                      |
| :------------------------------------------------------- | :------------------------------------------------------------ |
| Payloads: trigger payload, node inputs, outputs and logs | **14 days** after the run ends (`RUN_PAYLOAD_RETENTION_DAYS`) |
| Run summaries: statuses, timings, errors, tries          | **90 days** after the run ends (`RUN_RETENTION_DAYS`)         |

A running run is never purged. Once its payloads are purged, a run keeps its summary but can no longer be re-run.

## Worked example: a Discord outage

The demo workflow triages new GitHub issues ([ADR-0006](adr/0006-mvp-service-split.md#demo-workflow-issue-triage)). An issue titled "Crash on login" opens while Discord is down.

**Attempt 1** (`initial`):

| Node                                                | Status      | Notes                                                                                  |
| :-------------------------------------------------- | :---------- | :------------------------------------------------------------------------------------- |
| `trigger` · GitHub issue opened                     | `succeeded` | Output holds the title, labels and URL                                                 |
| `node_1` · condition: title or labels contain `bug` | `succeeded` | Rule 1 matched on the title, branch `then`                                             |
| `node_2` · GitHub add label `bug`                   | `succeeded` |                                                                                        |
| `node_3` · GitHub assign the lead                   | `succeeded` |                                                                                        |
| `node_4` · GitHub comment                           | `succeeded` |                                                                                        |
| `node_5` · Discord message in `#bugs`               | `failed`    | `discord_unavailable`, 4 tries (retries after 1 s, 5 s and 25 s), `deadLettered: true` |
| `node_6` · Discord DM to the lead                   | `canceled`  | `skippedBy: node_5`                                                                    |
| `node_7` · Discord message in `#general`            | `skipped`   | `skippedBy: node_1`                                                                    |

The run is `failed`, and the run list shows it with the error code `discord_unavailable`.

Once Discord is back, `POST /api/runs/{id}/rerun` with `{ "mode": "failed", "debug": true }` starts **attempt 2** (`failed`):

- `trigger`, `node_1` to `node_4` and `node_7` are copied from attempt 1. The issue is not labeled, assigned or commented a second time.
- `node_5` runs again with the same input, then `node_6` runs. Both succeed, and the run is `succeeded` on attempt 2.
- With debug on, `node_5`'s logs read like this:

  ```text
  param content: {{trigger.title}} → "Crash on login"
  job sent to connector.discord, try 1
  connector: discord.send_message try 1
  connector: POST discord.com/api/v10/channels/123/messages → HTTP 200 in 85 ms
  connector: succeeded in 86 ms
  ```

Attempt 1 still shows the failure, its 4 tries and the canceled DM. Re-run **all** would have labeled, assigned and commented on the issue a second time.
