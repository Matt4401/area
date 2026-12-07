---
status: proposed
date: 2026-12-01
decision-makers: AREA team (4 members)
supersedes: —
superseded-by: —
---

# ADR-0008: Message broker

> **Decision:** **RabbitMQ**, through the official `@nestjs/microservices` RMQ transport, for every exchange between `core` and connectors.
> **Why:** it is the only candidate that gives durable acknowledged jobs, a native dead-letter queue **and** request/reply out of the box.

## Context

[ADR-0001](0001-service-granularity.md) puts the execution path on a broker, and [ADR-0006](0006-mvp-service-split.md) sends **every** exchange between `core` and connectors through it. The [MVP message flows](../mvp.md#message-flows) need three patterns:

- **commands** acknowledged after processing (poll ticks, reaction jobs), redelivered if a connector dies;
- **events** (manifests, detected events, job results), published from the outbox;
- **RPC** (token request from a connector to `credentials`).

Failed jobs are retried 3 times with backoff, then land in a dead-letter queue (ENG-RETRY). Workers must survive stop/restart without losing work (ENG-ASYNC). We compare the brokers that have an **official NestJS integration**.

## Decision drivers

1. **No lost work**: durable messages, ack after processing, redelivery on crash.
2. **Retries and dead letters**: bounded retries with backoff and an inspectable DLQ, without writing a queue ourselves.
3. **All three patterns** (command, event, RPC) on one broker.
4. **Run cost**: one container in Docker Compose, easy to run on Kubernetes later.

## Options compared

|                         | **RabbitMQ**                     | Redis + BullMQ                         | NATS                           | Kafka                              |
| :---------------------- | :------------------------------- | :------------------------------------- | :----------------------------- | :--------------------------------- |
| Nest package            | `@nestjs/microservices` (RMQ)    | `@nestjs/bullmq`                       | `@nestjs/microservices` (NATS) | `@nestjs/microservices` (Kafka)    |
| 1. No lost work         | 🟢 **Durable queues, manual ack** | 🟡 Depends on Redis persistence (AOF)  | 🔴 At-most-once (NATS core; JetStream not in the official transport) | 🟢 Persistent log |
| 2. Retries and DLQ      | 🟢 **Native DLX**, backoff via TTL retry queues | 🟢 Built-in backoff, failed set replayable | 🔴 None                        | 🔴 Hand-written retry topics       |
| 3. Command, event, RPC  | 🟢 **All three**                  | 🟡 Jobs only, no RPC or fan-out        | 🟢 All three, but nothing persisted | 🟡 RPC is clumsy                |
| 4. Run cost             | 🟢 One container + management UI | 🟢 One container (+ Bull Board)        | 🟢 Very light                  | 🔴 Heavy to run and tune           |
| Access control          | 🟢 **Users per vhost, read/write/configure rights per queue** | 🟡 ACLs per key pattern, coarse for queues | 🟢 Per-subject permissions | 🟢 ACLs per topic |

- **Redis + BullMQ**: the strongest alternative. Retries, delayed and repeatable jobs are excellent, and would even cover the scheduler. But it is a job queue, not a broker: the token RPC and event fan-out would need a second mechanism. The Redis transport of `@nestjs/microservices` is plain pub/sub and loses messages.
- **NATS**: light and fast, but the official transport only speaks NATS core, which drops messages when no consumer is up. This fails driver 1.
- **Kafka**: durable, but oversized for our volume, heavy to operate, and per-message retry and DLQ must be built on top.

### Weighted decision matrix

Scores go from 1 (poor) to 5 (best). Weights come from the decision drivers: **3** = must-have, **2** = important, **1** = nice to have. **Total = Σ (weight × score)**. The last row recomputes with every weight at 1, to check the result does not depend on the weights we chose.

Scoring rubric:

| Criterion              | Weight | 1 means                                                | 3 means                                                              | 5 means                                                |
| :--------------------- | :----: | :----------------------------------------------------- | :------------------------------------------------------------------- | :----------------------------------------------------- |
| 1. No lost work        | 3      | At-most-once: messages dropped when no consumer is up  | Durable only if persistence is tuned; a crash can lose the last jobs | Durable queues or log with acknowledgement             |
| 2. Retries and DLQ     | 3      | None built in: we write retries and DLQ                | Retries built in, DLQ is a structure we declare                      | Backoff and a replayable failed set built in           |
| 3. Command, event, RPC | 2      | Neither RPC nor fan-out                                | Commands plus one of RPC or events, or all three without persistence | Commands, events and RPC all supported with durability |
| 4. Run cost            | 2      | Broker plus controllers to tune, far beyond our volume | One container with concepts to learn                                 | One light container                                    |
| 5. Access control      | 1      | Single shared credential                               | Coarse ACLs (key patterns)                                           | Per-user permissions per queue, topic or subject       |

| Criterion                   | Weight | **RabbitMQ** | Redis + BullMQ | NATS | Kafka |
| :-------------------------- | :----: | :----------: | :------------: | :--: | :---: |
| 1. No lost work             | 3      | **5**        | 3              | 1    | 5     |
| 2. Retries and DLQ          | 3      | **4**        | 5              | 1    | 2     |
| 3. Command, event, RPC      | 2      | **5**        | 2              | 3    | 3     |
| 4. Run cost                 | 2      | **4**        | 5              | 5    | 1     |
| 5. Access control           | 1      | **5**        | 3              | 5    | 5     |
| **Weighted total** (max 55) |        | **50**       | 41             | 27   | 34    |
| Equal weights (max 25)      |        | **23**       | 18             | 15   | 16    |

Score notes:

- **No lost work**: BullMQ keeps jobs in Redis memory; with the default snapshot persistence a crash can lose the last seconds of jobs, and AOF with `fsync always` costs throughput (3). NATS core delivers at most once and drops messages with no subscriber (1).
- **Retries and DLQ**: BullMQ has backoff and a replayable failed set built in (5). RabbitMQ has a native dead-letter exchange, but exponential backoff needs TTL retry queues that we declare (4). Kafka has neither: retry topics and DLQ are code we write (2).
- **Run cost**: Kafka needs a broker plus KRaft controller tuning, partitions and retention settings, far beyond our volume (1).
- **Command, event, RPC**: RabbitMQ covers all three with durability (5); BullMQ carries jobs only, no RPC or fan-out (2); NATS has all three but persists nothing (3); Kafka's RPC is clumsy (3).
- **Access control**: RabbitMQ gives users per vhost with read, write and configure rights per queue (5); Redis ACLs match key patterns, which is coarse for queues (3).

**Limit of this result**: RabbitMQ leads Redis + BullMQ by 9 points, on no lost work (+6) and command, event, RPC (+6). BullMQ wins on retries and run cost, but it cannot carry the token RPC or event fan-out, which would force a second messaging mechanism. No single weight change from 3 to 1 on any criterion makes another option win, and equal weights agree (23 to 18).

## Decision

RabbitMQ, with the official RMQ transport of `@nestjs/microservices`.

| Topic       | Rule                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------ |
| Durability  | Durable queues, persistent messages, `noAck: false`: a message is acked only after processing.         |
| Capacity    | `prefetchCount` per consumer, set by config (ENG-ASYNC).                                               |
| Retries     | Retry queues with a per-attempt TTL that dead-letter back to the work queue, 3 attempts max (policy in config). |
| Dead letter | After the last attempt, the message goes to a DLQ, inspectable and replayable (ENG-RETRY).            |
| RPC         | Token requests use the transport's request/reply. Tokens **never** appear in a persisted message or the DLQ. |
| Health      | A RabbitMQ indicator in the health endpoint (SYS-HEALTH).                                              |

## Security

The broker carries every job of the execution path. The main security questions are: **who can publish and consume**, **what is inside a message**, and **what happens to messages that fail**. The last one, the dead-letter queue, gets most of the attention: it is where data accumulates without anyone watching, and where a replay can trigger real actions in users' accounts.

### Dead-letter queue

A DLQ is **data at rest** (failed messages stay there until someone acts) and **replay is a privileged action** (it re-runs a side effect in a user's third-party account). Both are treated as such.

| Risk | Without care | Our rule |
| ---- | ------------ | -------- |
| **Sensitive data piling up** | Failed jobs keep their full payload (email bodies, tokens) indefinitely, outside the database and its retention job | Messages carry **references only** (`run_id`, `node_id`, `user_id`), never tokens or third-party content. Workers fetch the data they need when they run. A DLQ dump therefore exposes ids, not secrets |
| **Leaky error details** | The failure reason is copied into headers, including stack traces, URLs with query tokens or third-party error bodies | The worker writes a short error **code** and message to the headers. Full details go to the run record, through the logger's redaction list |
| **Poison message loop** | A malformed message fails, is retried forever and blocks the queue (denial of service) | Max **3 attempts**, then DLQ. A message that fails **schema validation** goes to the DLQ at once with no retry: retrying cannot fix it |
| **Unbounded growth** | A flood of failures (third-party outage, malicious input) fills the disk; RabbitMQ's disk alarm then **blocks every publisher** and stops the whole product | DLQ declared with a `x-max-length` and a message TTL set by config. Overflow and DLQ depth are exported as metrics and alerted on (SYS-OBS) |
| **Unsafe replay** | Anyone with management access re-publishes a job: the action runs twice, or runs for a user who deleted their account or disabled the workflow | Replay goes through a **`core` admin endpoint**, not the management UI. It is restricted to the admin role and audited (who, when, which message). Before running, the worker checks that the user, workflow and subscription still exist and are enabled. The **idempotency key** (`run_id + node_id`) stops a replay from repeating an effect that already succeeded |
| **Retention and deletion** | Deleting an account leaves its jobs in the DLQ | DLQ messages count as execution records: they follow the same retention, and account deletion purges messages for that `user_id` (SEC-GDPR) |

### Access and transport

| Aspect          | Content |
| --------------- | ------- |
| Attack surface  | AMQP port (internal only), management UI (port 15672), message contents, the DLQ. |
| What we get     | **Per-user permissions** on a dedicated vhost (`area`): each user gets regex-based configure / write / read rights per queue and exchange. Durable queues and acks (no silent loss). TLS support on AMQP. |
| What we must do | **No `guest` user** (removed in our image). **One broker user per service**, with rights limited to its own queues: a connector can consume its own jobs and publish results, but cannot read another connector's queue or the DLQ. Passwords come from secrets, never from the repository. **Management UI** is not exposed outside the cluster; it is reachable with `kubectl port-forward` only. **Consumers validate every message** against `contracts` and never trust a payload because it came through the broker. **TLS** on AMQP when the broker and services are on different hosts. |
| Residual risks  | On Compose, AMQP traffic is not encrypted. The RMQ transport of `@nestjs/microservices` connects with one URL per service, so per-service users must be set in configuration, not by the transport. A service whose broker credentials leak can publish fake jobs on the queues it may write to; consumers' validation and the checks before execution limit the impact. |
| Related features | ENG-RETRY (DLQ inspect/replay), ENG-ASYNC, SEC-GDPR, SYS-OBS, SYS-SECRETS. |

## Consequences

**Good**

- Ack, redelivery, DLQ and RPC are broker features, not code we maintain.
- The management UI makes queues and dead letters visible during the demo.

**Bad**

- Retry queues and DLX are RabbitMQ-specific and are not abstracted by `@nestjs/microservices`. The "switch broker by configuration" promise of [ADR-0002](0002-backend-framework.md) **no longer fully holds**: changing broker would mean rewriting the retry and DLQ setup.
- The official RMQ transport is basic: if we need topic exchanges or finer routing, we will have to configure them ourselves.
- One more stateful component to back up and monitor.

## Confirmation

- [ ] **Worker crash**: killing a connector during a job loses nothing; the job is redelivered and runs once (idempotency on `run_id + node_id`).
- [ ] **Retry and DLQ**: a reaction failing with 503 is retried 3 times with growing delays, then lands in the DLQ and can be replayed.
- [ ] **RPC**: a connector gets a token from `credentials` over the broker, and no token appears in queues or the DLQ.
- [ ] **Broker down**: the health endpoint fails when RabbitMQ is stopped, and work resumes when it comes back.
- [ ] **DLQ content**: after a failed job, the DLQ message holds only ids and an error code; no token, email body or stack trace.
- [ ] **Poison message**: a message that fails schema validation lands in the DLQ on the first attempt, and the work queue keeps flowing.
- [ ] **DLQ bound**: flooding the DLQ beyond `x-max-length` drops the oldest messages and raises the metric; publishers are never blocked.
- [ ] **Replay guard**: replaying a job for a disabled workflow or a deleted user does nothing and is logged; replaying an already-succeeded job does not repeat the action. A non-admin replay is refused (`403`).
- [ ] **Isolation**: with `connector-gmail`'s broker credentials, consuming `connector-github`'s queue or the DLQ is refused.

## Revisit when

- Scheduling or retries become the main need (consider BullMQ alongside RabbitMQ).
- Volume or event replay needs outgrow RabbitMQ (consider Kafka).

## Related

- [ADR-0001: Service granularity](0001-service-granularity.md), [ADR-0002: Back-end framework](0002-backend-framework.md), [ADR-0006: MVP service split](0006-mvp-service-split.md).
- [MVP scope](../mvp.md) (message flows, runtime semantics).
- Nest documentation: [Microservices › RabbitMQ](https://docs.nestjs.com/microservices/rabbitmq), [Techniques › Queues](https://docs.nestjs.com/techniques/queues).
