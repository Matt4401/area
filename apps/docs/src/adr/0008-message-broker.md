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

- **Redis + BullMQ**: the strongest alternative. Retries, delayed and repeatable jobs are excellent, and would even cover the scheduler. But it is a job queue, not a broker: the token RPC and event fan-out would need a second mechanism. The Redis transport of `@nestjs/microservices` is plain pub/sub and loses messages.
- **NATS**: light and fast, but the official transport only speaks NATS core, which drops messages when no consumer is up. This fails driver 1.
- **Kafka**: durable, but oversized for our volume, heavy to operate, and per-message retry and DLQ must be built on top.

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

## Revisit when

- Scheduling or retries become the main need (consider BullMQ alongside RabbitMQ).
- Volume or event replay needs outgrow RabbitMQ (consider Kafka).

## Related

- [ADR-0001: Service granularity](0001-service-granularity.md), [ADR-0002: Back-end framework](0002-backend-framework.md), [ADR-0006: MVP service split](0006-mvp-service-split.md).
- [MVP scope](../mvp.md) (message flows, runtime semantics).
- Nest documentation: [Microservices › RabbitMQ](https://docs.nestjs.com/microservices/rabbitmq), [Techniques › Queues](https://docs.nestjs.com/techniques/queues).
