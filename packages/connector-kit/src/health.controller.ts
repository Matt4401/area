import {
  Controller,
  Get,
  Header,
  HttpStatus,
  Inject,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import { HealthCheckService } from '@nestjs/terminus';
import { type HealthCheckResponse, healthCheckResponse } from '@area/contracts';
import { DbHealthIndicator } from '@area/db/health';
import { BrokerHealthIndicator } from '@area/messaging';

/** Injection token of the connector's database name (`ConnectorOptions.db.name`). */
export const CONNECTOR_DB = Symbol('CONNECTOR_DB');

/**
 * Readiness (SYS-HEALTH, ADR-0008), used by the image healthcheck: `postgres.<db>` and
 * `rabbitmq`, 503 when either is down. Same body as core's `/api/health`.
 */
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly dbHealth: DbHealthIndicator,
    private readonly broker: BrokerHealthIndicator,
    @Inject(CONNECTOR_DB) private readonly db: string,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async check(
    @Res({ passthrough: true }) reply: { status(code: number): unknown },
  ): Promise<HealthCheckResponse> {
    try {
      // Parsed: only the contract's fields leave, never data an indicator added by mistake.
      return healthCheckResponse.parse(
        await this.health.check([
          this.dbHealth.pingCheck(this.db),
          () => this.broker.isConnected(),
        ]),
      );
    } catch (error) {
      // Terminus throws its result in a 503: answer it as is.
      if (!(error instanceof ServiceUnavailableException)) throw error;
      reply.status(HttpStatus.SERVICE_UNAVAILABLE);
      return healthCheckResponse.parse(error.getResponse());
    }
  }
}
