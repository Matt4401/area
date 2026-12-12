import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse } from '@nestjs/swagger';
import { Public } from '@area/auth-kit';
import { MessagingClient } from '@area/messaging';
import { HealthResponseDto } from './health.dto.ts';

/**
 * Readiness: `ok` while core reaches the broker, `degraded` (503) while it does
 * not (SYS-HEALTH). `/api/ping` stays the liveness probe of the image. No session: Traefik and
 * the orchestrator call it.
 */
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly messaging: MessagingClient) {}

  @Get()
  @ApiOkResponse({ type: HealthResponseDto })
  @ApiServiceUnavailableResponse({ type: HealthResponseDto })
  check(@Res({ passthrough: true }) reply: { status(code: number): unknown }): HealthResponseDto {
    if (this.messaging.isConnected()) return { status: 'ok' };
    reply.status(HttpStatus.SERVICE_UNAVAILABLE);
    return { status: 'degraded' };
  }
}
