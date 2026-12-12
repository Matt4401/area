import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import { HealthResponseDto } from './health.dto.ts';

/** Liveness: answers as long as the process serves HTTP (image healthcheck). */
@Controller('ping')
export class PingController {
  @Get()
  @ApiOkResponse({ type: HealthResponseDto })
  ping(): HealthResponseDto {
    return { status: 'ok' };
  }
}
