import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@area/contracts';

@Controller('ping')
export class PingController {
  @Get()
  ping(): HealthResponse {
    return { status: 'ok' };
  }
}
