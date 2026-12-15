import { Injectable } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { HealthIndicatorService } from '@nestjs/terminus';

/**
 * SYS-HEALTH indicator of core's in-process scheduler (`@nestjs/schedule`): down when a
 * registered cron job is stopped, e.g. the purge of unconfirmed accounts. Reads memory only.
 */
@Injectable()
export class SchedulerHealthIndicator {
  constructor(
    private readonly health: HealthIndicatorService,
    private readonly registry: SchedulerRegistry,
  ) {}

  /** `scheduler`: up with the number of jobs while every one is active. */
  check(key = 'scheduler') {
    const jobs = [...this.registry.getCronJobs().values()];
    const check = this.health.check(key);
    return jobs.every((job) => job.isActive)
      ? check.up({ jobs: jobs.length })
      : check.down({ jobs: jobs.length, message: 'stopped' });
  }
}
