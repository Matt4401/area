import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import { Public } from '@area/auth-kit';
import { healthResponse } from '@area/contracts';
import { createZodDto } from 'nestjs-zod';

// The Zod schema stays in @area/contracts; the class only lets Swagger see it.
class HealthResponseDto extends createZodDto(healthResponse) {}

// Health check for Docker and Traefik: no session.
@Public()
@Controller('ping')
export class PingController {
  @Get()
  @ApiOkResponse({ type: HealthResponseDto })
  ping(): HealthResponseDto {
    return { status: 'ok' };
  }
}
