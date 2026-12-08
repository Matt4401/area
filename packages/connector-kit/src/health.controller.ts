import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@area/contracts';

/** Liveness probe, used by the compose healthcheck and the scaffold test. */
@Controller('health')
export class HealthController {
  @Get()
  check(): HealthResponse {
    return { status: 'ok' };
  }
}
