import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.ts';
import { PingController } from './ping.controller.ts';

@Module({ controllers: [PingController, HealthController] })
export class GatewayModule {}
