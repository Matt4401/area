import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { HealthController } from './health.controller.ts';
import { OriginCheckMiddleware } from './origin-check.middleware.ts';
import { PingController } from './ping.controller.ts';

@Module({ controllers: [PingController, HealthController] })
export class GatewayModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Every route of every module: the check belongs to the gateway, not to each module.
    consumer.apply(OriginCheckMiddleware).forRoutes('{*splat}');
  }
}
