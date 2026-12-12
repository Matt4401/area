# @area/messaging

Sends and consumes RabbitMQ messages between `core` and connectors ([ADR-0008](../../apps/docs/src/adr/0008-message-broker.md)), on the RMQ transport of `@nestjs/microservices`. Every message is a versioned envelope validated against [`@area/contracts`](../contracts/src/messages/), on the way out and on the way in.

## Use it in a service

```ts
// env.ts: <PREFIX>_BROKER_URL, e.g. amqp://core:<pw>@rabbitmq:5672/area
const env = z.object({ ...brokerEnv('CORE') });

// app module
@Module({ imports: [createConfigModule(env), MessagingModule.forRoot({ envPrefix: 'CORE' })] })
class AppModule {}

// main.ts: one consumer per work queue the service owns
consumeQueues(app, 'CORE', [{ queue: 'core.engine', prefetchCount: 10 }]);
await app.startAllMicroservices();
```

## Handle a message

```ts
@Controller()
class EngineHandlers {
  @OnMessage('core.engine', 'job.result.v1')
  async result(@Payload() message: Message<'job.result.v1'>) {
    // ...
    throw new MessageFailure('missing_key', 'trigger.title is missing', { retryable: false });
  }

  @OnRequest('core.credentials', 'token.request.v1')
  async token(@Payload() message: Message<'token.request.v1'>): Promise<Message<'token.reply.v1'>> {
    // the return value is the reply, sent over direct reply-to (never stored)
  }
}
```

What happens to a delivery:

| Outcome                                          | Message goes to                                   |
| ------------------------------------------------ | ------------------------------------------------- |
| Handler returns                                  | acked, gone                                       |
| `MessageFailure` with `retryable: true`, or any other error | `<queue>.retry.<n>`, back after its delay, up to 3 times |
| Permanent failure, or the last retry failed      | `<queue>.dlq`, with `x-area-error-code` and `x-area-error-message` headers (no stack trace) |
| Envelope or payload fails validation             | `<queue>.dlq` at once (`invalid_message`)          |
| No handler for its pattern on this queue         | `<queue>.dlq`, through the queue's dead-letter route |
| Consumer stops before the handler returns        | redelivered to the next consumer                  |

Handlers must be idempotent: a redelivered message can run twice. Requests are never retried; their caller gets the error.

**Who sent it.** `MessagingClient.publish` sets the AMQP `user-id` to the service's broker user, which RabbitMQ checks against the connection. `messaging.publisherOf(ctx.getMessage())` (with `@Ctx() ctx: RmqContext`) returns that verified user, also after a retry: the service republishes as itself and keeps the original in `x-area-publisher`, which is trusted only on a message the service sent itself. It is `undefined` for a message published without `user-id`.

## Send a message

```ts
constructor(private readonly messaging: MessagingClient) {}

await this.messaging.publish('connector.github', reactionJob); // resolves on the broker's confirm
const reply = await this.messaging.request('core.credentials', tokenRequest, 'token.reply.v1');
```

`publish` refuses a message that does not match its schema. `request` rejects after `requestTimeoutMs` (default 5 s). `isConnected()` is the health indicator.

## Outbox and inbox

A message that follows a database change (event detected, job result, reaction job) is written **in the same transaction** as the change, then published by a relay. A consumer records each message id **in the same transaction** as its processing, and skips a message it has already processed. Together: a crash between a commit and a publish loses nothing, and a republished message runs once (ADR-0008).

1. Add the two tables to the database's schema, then `pnpm db:generate` (it builds this package first: drizzle-kit loads `@area/messaging/tables` from `dist/`, which only imports `drizzle-orm`):

   ```ts
   // src/db/schema.ts
   export { outbox, processedMessages } from '@area/messaging/tables';
   ```

2. Write to the outbox inside the change's transaction, and run its relay:

   ```ts
   await db.transaction(async (tx) => {
     await tx.insert(dedupKeys).values({ triggerId, eventKey });
     await enqueue(tx, 'core.engine', eventDetected);
   });

   @Module({ imports: [OutboxModule.forRoot({ db: 'connector_github' })] })
   ```

   The relay reads unsent rows with `FOR UPDATE SKIP LOCKED` (replicas share the work), publishes them with confirms, marks them sent, and purges sent rows and inbox ids after 7 days. `enqueue` refuses the token RPC and any message that does not match its schema.

3. Process each message once:

   ```ts
   @OnMessage('core.engine', 'job.result.v1')
   result(@Payload() message: Message<'job.result.v1'>) {
     return this.db.transaction((tx) => handleOnce(tx, message, async (tx) => { /* ... */ }));
   }
   ```

## Tests

`pnpm --filter @area/messaging test` starts RabbitMQ (the image of `compose.yaml`), the `broker-bootstrap` image and PostgreSQL with Testcontainers, so it needs Docker. It checks ack, redelivery after a consumer stops, retries and their delays, dead letters and their headers, validation, requests and their timeout, the health indicator across a broker restart, delivery after a crash between commit and publish, two relays sharing an outbox, and duplicates absorbed by the inbox. The outbox and inbox tables of [test/fixtures/service](test/fixtures/service/) are generated by drizzle-kit, as in a real service.
