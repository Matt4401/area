import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { DbHealthIndicator } from '@area/db/health';
import { BrokerHealthIndicator } from '@area/messaging';
import { GoogleHealthIndicator } from './google.health.ts';
import { HealthController } from './health.controller.ts';
import { OriginCheckMiddleware } from './origin-check.middleware.ts';
import { PingController } from './ping.controller.ts';
import { SchedulerHealthIndicator } from './scheduler.health.ts';

@Module({
  // No Terminus logger: each indicator logs why it is down, without the noise of the whole result.
  imports: [TerminusModule.forRoot({ logger: false })],
  controllers: [PingController, HealthController],
  providers: [
    DbHealthIndicator,
    BrokerHealthIndicator,
    SchedulerHealthIndicator,
    GoogleHealthIndicator,
  ],
})
export class GatewayModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Every route of every module: the check belongs to the gateway, not to each module.
    consumer.apply(OriginCheckMiddleware).forRoutes('{*splat}');
  }
}
