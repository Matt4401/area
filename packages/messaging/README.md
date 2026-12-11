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

## Send a message

```ts
constructor(private readonly messaging: MessagingClient) {}

await this.messaging.publish('connector.github', reactionJob); // resolves on the broker's confirm
const reply = await this.messaging.request('core.credentials', tokenRequest, 'token.reply.v1');
```

`publish` refuses a message that does not match its schema. `request` rejects after `requestTimeoutMs` (default 5 s). `isConnected()` is the health indicator.

## Tests

`pnpm --filter @area/messaging test` starts RabbitMQ (the image of `compose.yaml`) and the `broker-bootstrap` image with Testcontainers, so it needs Docker. It checks ack, redelivery after a consumer stops, retries and their delays, dead letters and their headers, validation, requests and their timeout, and the health indicator across a broker restart.
