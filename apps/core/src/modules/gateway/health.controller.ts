import {
  Controller,
  Get,
  Header,
  HttpStatus,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import { HealthCheckService } from '@nestjs/terminus';
import { ApiOkResponse, ApiServiceUnavailableResponse } from '@nestjs/swagger';
import { Public } from '@area/auth-kit';
import { type HealthCheckResponse, healthCheckResponse } from '@area/contracts';
import { DbHealthIndicator } from '@area/db/health';
import { BrokerHealthIndicator } from '@area/messaging';
import { GoogleHealthIndicator } from './google.health.ts';
import { HealthCheckResponseDto } from './health.dto.ts';
import { SchedulerHealthIndicator } from './scheduler.health.ts';

/** One pool per stateful module (ADR-0004): each can break on its own. */
export const CORE_DATABASES = [
  'identity',
  'credentials',
  'workflow',
  'catalog',
  'scheduler',
  'engine',
];

/**
 * Readiness (SYS-HEALTH): each dependency on its own line. 503 when a required one is down
 * (PostgreSQL, RabbitMQ, scheduler); Google OIDC only degrades it. Every check has a timeout,
 * so it answers in under 1 s. `/api/ping` stays the liveness probe. No session: the container
 * healthcheck, Traefik and operators call it.
 */
@Public()
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly db: DbHealthIndicator,
    private readonly broker: BrokerHealthIndicator,
    private readonly scheduler: SchedulerHealthIndicator,
    private readonly google: GoogleHealthIndicator,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: HealthCheckResponseDto, description: '`ok`, or `degraded` (Google)' })
  @ApiServiceUnavailableResponse({
    type: HealthCheckResponseDto,
    description: '`error`: a required dependency is down; `shutting_down`',
  })
  async check(
    @Res({ passthrough: true }) reply: { status(code: number): unknown },
  ): Promise<HealthCheckResponse> {
    try {
      // Parsed: only the contract's fields leave, never data an indicator added by mistake.
      return healthCheckResponse.parse(
        await this.health.check([
          ...CORE_DATABASES.map((name) => this.db.pingCheck(name)),
          () => this.broker.isConnected(),
          () => this.scheduler.check(),
          () => this.google.check(),
        ]),
      );
    } catch (error) {
      // Terminus throws its result in a 503: answer it as is, not as Problem Details.
      if (!(error instanceof ServiceUnavailableException)) throw error;
      reply.status(HttpStatus.SERVICE_UNAVAILABLE);
      return healthCheckResponse.parse(error.getResponse());
    }
  }
}
