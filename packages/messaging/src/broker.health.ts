import { Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { MessagingClient } from './client.ts';

/**
 * SYS-HEALTH indicator of RabbitMQ (ADR-0008): up while the service's connection is open.
 * It asks the connection manager, never the broker, so it answers at once. Provide it next to
 * `TerminusModule`.
 */
@Injectable()
export class BrokerHealthIndicator {
  constructor(
    private readonly health: HealthIndicatorService,
    private readonly messaging: MessagingClient,
  ) {}

  /** `rabbitmq`: down while the connection is lost (amqp-connection-manager keeps retrying). */
  isConnected(key = 'rabbitmq') {
    const check = this.health.check(key);
    return this.messaging.isConnected() ? check.up() : check.down({ message: 'disconnected' });
  }
}
