import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { EngineRetention } from '#modules/engine/engine.retention.ts';

export const RUN_RETENTION_JOB = 'purge-run-data';

/** Hourly retention of run data (ADR-0024); the engine owns the SQL (ADR-0006). */
@Injectable()
export class RunRetentionJob {
  private readonly logger = new Logger(RunRetentionJob.name);

  constructor(private readonly retention: EngineRetention) {}

  @Cron(CronExpression.EVERY_HOUR, { name: RUN_RETENTION_JOB })
  async run(): Promise<void> {
    try {
      const { payloads, runs, versions } = await this.retention.purge();
      if (payloads + runs + versions > 0) {
        this.logger.log(`Purged ${payloads} payload(s), ${runs} run(s), ${versions} version(s)`);
      }
    } catch (error) {
      // The next run retries; a failing purge must not crash the process.
      this.logger.error('Purge of run data failed', error);
    }
  }
}
