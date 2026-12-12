import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@area/config';
import type { ConnectorManifest } from '@area/contracts';
import { CORE_QUEUES, MessagingClient } from '@area/messaging';
import { CONNECTOR_MANIFEST } from './manifest.token.ts';

/**
 * Tells `catalog` the connector is alive, every `HEARTBEAT_INTERVAL_MS`
 * (default 30 s); after three missed beats it shows the service as
 * unavailable (ADR-0020). Started by `bootstrapConnector`.
 */
@Injectable()
export class Heartbeat implements OnModuleDestroy {
  private readonly logger = new Logger('Heartbeat');
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly messaging: MessagingClient,
    private readonly config: ConfigService,
    @Inject(CONNECTOR_MANIFEST) private readonly manifest: ConnectorManifest,
  ) {}

  start(): void {
    if (this.timer) return;
    const interval = this.config.getOrThrow<number>('HEARTBEAT_INTERVAL_MS');
    this.timer = setInterval(() => void this.beat(), interval);
    this.timer.unref();
  }

  /** Publishes one heartbeat; a broker outage is logged, the next beat tries again. */
  async beat(): Promise<void> {
    try {
      await this.messaging.publish(CORE_QUEUES.catalog, {
        id: crypto.randomUUID(),
        type: 'connector.heartbeat',
        version: 1,
        occurredAt: new Date().toISOString(),
        payload: { name: this.manifest.name, version: this.manifest.version },
      });
    } catch (err) {
      this.logger.warn(`heartbeat not sent: ${(err as Error).message}`);
    }
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }
}
