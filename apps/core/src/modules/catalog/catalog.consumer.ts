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

/** Stores the manifests the connectors publish at startup (ADR-0020). */
@Controller()
export class CatalogConsumer {
  private readonly logger = new Logger('Catalog');

  constructor(
    private readonly repository: CatalogRepository,
    private readonly messaging: MessagingClient,
  ) {}

  @OnMessage(CORE_QUEUES.catalog, 'manifest.v1')
  async onManifest(
    @Payload() message: Message<'manifest.v1'>,
    @Ctx() ctx: RmqContext,
  ): Promise<void> {
    const { name, version } = message.payload;
    // Only connector-x may describe service x (ADR-0020).
    const publisher = this.messaging.publisherOf(ctx.getMessage());
    if (publisher !== connectorUser(name)) {
      throw new MessageFailure(
        'forbidden_publisher',
        `${publisher ?? 'unknown'} cannot publish ${name}`,
        {
          retryable: false,
        },
      );
    }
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
}
