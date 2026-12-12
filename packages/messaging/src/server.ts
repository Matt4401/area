import { ConfigService } from '@area/config';
import type { INestApplication } from '@nestjs/common';
import { ServerRMQ } from '@nestjs/microservices';
import { type BrokerEnvPrefix, brokerUrlKey } from './env.ts';
import { queueTransport } from './queues.ts';

export interface ConsumeOptions {
  /** Work queue, declared by `broker-bootstrap` (services may not declare queues). */
  readonly queue: string;
  /** Unacked messages this consumer holds at once. Default 10. */
  readonly prefetchCount?: number;
}

/** Consumes one work queue; only handlers declared for that queue run on it. */
export class QueueServer extends ServerRMQ {
  constructor(url: string, { queue, prefetchCount = 10 }: ConsumeOptions) {
    super({
      urls: [url],
      queue,
      noAck: false,
      // broker-bootstrap owns the topology: services have no configure right.
      noAssert: true,
      prefetchCount,
    });
    this.setTransportId(queueTransport(queue));
  }
}

/**
 * Attaches one consumer per work queue to a Nest app, then call
 * `app.startAllMicroservices()`. Needs `MessagingModule.forRoot` and
 * `brokerEnv(envPrefix)` in the config schema.
 */
export function consumeQueues(
  app: INestApplication,
  envPrefix: BrokerEnvPrefix,
  queues: readonly ConsumeOptions[],
): void {
  const url = app.get(ConfigService).getOrThrow<string>(brokerUrlKey(envPrefix));
  for (const options of queues) {
    app.connectMicroservice(
      { strategy: new QueueServer(url, options) },
      { inheritAppConfig: true },
    );
  }
}
