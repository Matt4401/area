import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import { Public } from '@area/auth-kit';
import { HealthResponseDto } from './health.dto.ts';

/** Liveness: answers as long as the process serves HTTP. Readiness is `/api/health`. No session. */
@Public()
@Controller('ping')
export class PingController {
  @Get()
  @ApiOkResponse({ type: HealthResponseDto })
  ping(): HealthResponseDto {
    return { status: 'ok' };
  }
}
