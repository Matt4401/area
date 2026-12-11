import { Controller, Logger } from '@nestjs/common';
import { Payload } from '@nestjs/microservices';
import type { Message } from '@area/contracts';
import { CORE_QUEUES, OnMessage } from '@area/messaging';

/**
 * Manifests the connectors publish at startup (ADR-0008). Only logged for now:
 * storing the catalogue belongs to the catalog module's own issue.
 */
@Controller()
export class CatalogConsumer {
  private readonly logger = new Logger('Catalog');

  @OnMessage(CORE_QUEUES.catalog, 'manifest.v1')
  onManifest(@Payload() message: Message<'manifest.v1'>): void {
    const { name, actions, reactions } = message.payload;
    this.logger.log(
      `manifest received: ${name} (${actions.length} actions, ${reactions.length} reactions)`,
    );
  }
}
