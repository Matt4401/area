import { type Message, type MessagePattern, parseMessage } from '@area/contracts';
import { Logger, type OnModuleDestroy } from '@nestjs/common';
import { ClientRMQ, RmqRecord } from '@nestjs/microservices';
import amqp, { type AmqpConnectionManager, type ChannelWrapper } from 'amqp-connection-manager';
import { firstValueFrom, timeout } from 'rxjs';
import { PUBLISHER_HEADER } from './queues.ts';

/** Pattern a message travels on: `<type>.v<version>`. */
export const patternOf = (message: { type: string; version: number }) =>
  `${message.type}.v${message.version}`;

function assertValid(pattern: string, message: unknown): void {
  const parsed = parseMessage(pattern, message);
  if (!parsed.ok) {
    throw new Error(`Refusing to send ${pattern}: ${parsed.reason}`);
  }
}

/**
 * Publishes messages and sends requests (ADR-0008). Every message is validated
 * against `contracts` before it leaves.
 */
export class MessagingClient implements OnModuleDestroy {
  private readonly logger = new Logger('Messaging');
  private readonly connection: AmqpConnectionManager;
  private readonly channel: ChannelWrapper;
  private readonly requestClients = new Map<string, ClientRMQ>();
  /** This service's broker user, from its URL. */
  readonly user: string;

  constructor(
    private readonly url: string,
    private readonly options: { requestTimeoutMs: number; publishTimeoutMs: number },
  ) {
    this.user = decodeURIComponent(new URL(url).username);
    this.connection = amqp.connect([url]);
    this.connection.on('disconnect', ({ err }) => this.logger.warn(`broker: ${err?.message}`));
    // Confirm channel: publish() resolves once the broker has the message.
    this.channel = this.connection.createChannel({
      confirm: true,
      json: false,
      publishTimeout: options.publishTimeoutMs,
    });
    // The wrapper emits "error" when it cannot reopen the channel after a
    // reconnect (e.g. the broker closes the connection meanwhile) and tries
    // again on the next one. Unlistened, that emit throws and its rejection
    // goes unhandled, which stops the process.
    this.channel.on('error', (err) =>
      this.logger.warn(`broker channel: ${err instanceof Error ? err.message : String(err)}`),
    );
  }

  /**
   * Publishes `message` to `queue`, persistent, and resolves once the broker
   * confirms it. Readable by a `@OnMessage(queue, pattern)` handler.
   */
  async publish(queue: string, message: Message<MessagePattern>): Promise<void> {
    const pattern = patternOf(message);
    assertValid(pattern, message);
    await this.channel.sendToQueue(queue, Buffer.from(JSON.stringify({ pattern, data: message })), {
      persistent: true,
      contentType: 'application/json',
      messageId: message.id,
      // RabbitMQ refuses a user-id that is not the connection's user, so
      // consumers can trust it: see publisherOf.
      userId: this.user,
    });
  }

  /**
   * Broker user that published `message`, as RabbitMQ verified it, or
   * undefined when the publisher did not set it. A message this service moved
   * to a retry queue carries the original publisher in a header, trusted only
   * because RabbitMQ verified that this service sent it.
   */
  publisherOf(message: {
    properties?: { userId?: unknown; headers?: Record<string, unknown> };
  }): string | undefined {
    const { userId, headers } = message.properties ?? {};
    if (userId !== this.user) return typeof userId === 'string' ? userId : undefined;
    const original = headers?.[PUBLISHER_HEADER];
    return typeof original === 'string' ? original : this.user;
  }

  /**
   * Sends a request to `queue` and returns its validated reply, over direct
   * reply-to (the reply is never stored). Rejects after the request timeout.
   * Carries this service's broker user, verified by RabbitMQ, like `publish`.
   */
  async request<R extends MessagePattern>(
    queue: string,
    message: Message<MessagePattern>,
    replyPattern: R,
  ): Promise<Message<R>> {
    const pattern = patternOf(message);
    assertValid(pattern, message);
    const reply = await firstValueFrom(
      this.requestClient(queue)
        // user-id as in publish: the responder can trust who asks (publisherOf).
        .send<unknown>(pattern, new RmqRecord(message, { userId: this.user }))
        .pipe(timeout(this.options.requestTimeoutMs)),
    );
    const parsed = parseMessage(replyPattern, reply);
    if (!parsed.ok) throw new Error(`Invalid reply to ${pattern}: ${parsed.reason}`);
    return parsed.message;
  }

  /** True while the connection to the broker is up (health indicator, SYS-HEALTH). */
  isConnected(): boolean {
    return this.connection.isConnected();
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled([...this.requestClients.values()].map((client) => client.close()));
    await this.channel.close().catch(() => undefined);
    // Closed during a connection attempt, amqp-connection-manager waits out its
    // whole reconnect delay (5 s) before resolving: only wait when connected.
    const closing = this.connection.close();
    if (this.isConnected()) await closing;
    else closing.catch(() => undefined);
  }

  private requestClient(queue: string): ClientRMQ {
    let client = this.requestClients.get(queue);
    if (!client) {
      // Requests are not persistent: a lost one times out and is asked again.
      client = new ClientRMQ({ urls: [this.url], queue, noAssert: true, persistent: false });
      this.requestClients.set(queue, client);
    }
    return client;
  }
}
