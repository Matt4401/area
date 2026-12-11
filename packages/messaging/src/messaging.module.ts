import { ConfigService } from '@area/config';
import { type DynamicModule, Module } from '@nestjs/common';
import { MessagingClient } from './client.ts';
import { DeliveryInterceptor } from './delivery.interceptor.ts';
import { brokerUrlKey } from './env.ts';
import { MESSAGING_OPTIONS, type MessagingOptions } from './options.ts';

/**
 * Provides the `MessagingClient` and what `@OnMessage` / `@OnRequest` need,
 * once per service. Needs the service's config module with
 * `brokerEnv(envPrefix)` in its schema. Consumers are attached with
 * `consumeQueues(app, envPrefix, queues)`.
 */
@Module({})
export class MessagingModule {
  static forRoot(options: MessagingOptions): DynamicModule {
    return {
      module: MessagingModule,
      global: true,
      providers: [
        { provide: MESSAGING_OPTIONS, useValue: options },
        {
          provide: MessagingClient,
          inject: [ConfigService],
          useFactory: (config: ConfigService) =>
            new MessagingClient(config.getOrThrow<string>(brokerUrlKey(options.envPrefix)), {
              requestTimeoutMs: options.requestTimeoutMs ?? 5_000,
              publishTimeoutMs: options.publishTimeoutMs ?? 10_000,
            }),
        },
        DeliveryInterceptor,
      ],
      exports: [MESSAGING_OPTIONS, MessagingClient, DeliveryInterceptor],
    };
  }
}
