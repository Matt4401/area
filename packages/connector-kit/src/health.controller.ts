import { Controller, Get, HttpCode, HttpStatus, Res } from '@nestjs/common';
import type { HealthResponse } from '@area/contracts';
import { MessagingClient } from '@area/messaging';

/**
 * Health probe, used by the compose healthcheck and the scaffold test:
 * `ok` while the broker connection is up, `degraded` (503) while it is not
 * (ADR-0008, SYS-HEALTH).
 */
@Controller('health')
export class HealthController {
  constructor(private readonly messaging: MessagingClient) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  check(@Res({ passthrough: true }) reply: { status(code: number): unknown }): HealthResponse {
    if (this.messaging.isConnected()) return { status: 'ok' };
    reply.status(HttpStatus.SERVICE_UNAVAILABLE);
    return { status: 'degraded' };
  }
}
