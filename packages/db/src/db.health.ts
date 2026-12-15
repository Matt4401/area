import { Injectable, Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { type Duration, HealthIndicatorService } from '@nestjs/terminus';
import { sql } from 'drizzle-orm';
import { type Db, getDbToken } from './db.module.ts';

/** Leaves room for the other checks: the whole health endpoint answers in under 1 s (SYS-HEALTH). */
export const DB_HEALTH_TIMEOUT: Duration = '500ms';

/**
 * SYS-HEALTH indicator of the databases registered by {@link DbModule} (ADR-0005). Provide it
 * next to `TerminusModule`:
 *
 * ```ts
 * @Module({ imports: [TerminusModule], providers: [DbHealthIndicator] })
 * ```
 */
@Injectable()
export class DbHealthIndicator {
  private readonly logger = new Logger('DbHealth');

  constructor(
    private readonly health: HealthIndicatorService,
    private readonly moduleRef: ModuleRef,
  ) {}

  /**
   * `postgres.<name>`: `SELECT 1` on the pool of `DbModule.forRoot({ name })`, down after
   * `timeout`. The driver's error goes to the log only: it can name a host, a role or a database.
   */
  pingCheck(name: string, timeout: Duration = DB_HEALTH_TIMEOUT) {
    const db = this.moduleRef.get<Db>(getDbToken(name), { strict: false });
    const key = `postgres.${name}`;
    return this.health
      .check(key)
      .attempt(async () => {
        await db.execute(sql`select 1`);
      })
      .withTimeout(timeout)
      .withFailureData((error: unknown) => {
        this.logger.warn(`${key} is down: ${error instanceof Error ? error.message : 'unknown'}`);
        return { message: 'unreachable' };
      });
  }
}
