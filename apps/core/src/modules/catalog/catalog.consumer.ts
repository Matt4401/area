import { Controller, Logger } from '@nestjs/common';
import { Ctx, Payload, type RmqContext } from '@nestjs/microservices';
import type { Message } from '@area/contracts';
import {
  CORE_QUEUES,
  handleOnce,
  MessageFailure,
  MessagingClient,
  OnMessage,
} from '@area/messaging';
import { CatalogRepository } from './catalog.repository.ts';

/** Broker user allowed to speak for service `name` (infra/rabbitmq, connector compose). */
export const connectorUser = (name: string) => `connector-${name}`;

/** Manifests and heartbeats the connectors publish (ADR-0020). */
@Controller()
export class CatalogConsumer {
  private readonly logger = new Logger('Catalog');

  constructor(
    private readonly repository: CatalogRepository,
    private readonly messaging: MessagingClient,
  ) {}

  /** Stores the service's current manifest, published at every connector startup. */
  @OnMessage(CORE_QUEUES.catalog, 'manifest.v1')
  async onManifest(
    @Payload() message: Message<'manifest.v1'>,
    @Ctx() ctx: RmqContext,
  ): Promise<void> {
    const { name, version } = message.payload;
    this.assertPublisher(ctx, name);
    let stored = false;
    await this.repository.db.transaction((tx) =>
      handleOnce(tx, message, async (tx) => {
        stored = await this.repository.saveManifest(
          tx,
          message.payload,
          new Date(message.occurredAt),
        );
      }),
    );
    if (stored) this.logger.log(`manifest stored: ${name} ${version}`);
  }

  /** The connector is alive: no inbox, recording the time twice is harmless. */
  @OnMessage(CORE_QUEUES.catalog, 'connector.heartbeat.v1')
  async onHeartbeat(
    @Payload() message: Message<'connector.heartbeat.v1'>,
    @Ctx() ctx: RmqContext,
  ): Promise<void> {
    const { name } = message.payload;
    this.assertPublisher(ctx, name);
    // occurredAt, not now: a heartbeat stuck in the queue must not revive a dead connector.
    const known = await this.repository.touch(name, new Date(message.occurredAt));
    if (!known) this.logger.warn(`heartbeat from ${name}, which has published no manifest`);
  }

  /** Only connector-x may speak for service x, as RabbitMQ verified (ADR-0020). */
  private assertPublisher(ctx: RmqContext, name: string): void {
    const publisher = this.messaging.publisherOf(ctx.getMessage());
    if (publisher !== connectorUser(name)) {
      throw new MessageFailure(
        'forbidden_publisher',
        `${publisher ?? 'unknown'} cannot speak for ${name}`,
        { retryable: false },
      );
    }
  }
}
