import { Module } from '@nestjs/common';
import { DbModule } from '@area/db';
import { CatalogModule } from '#modules/catalog/catalog.module.ts';
import { EngineModule } from '#modules/engine/engine.module.ts';
import { WorkflowModule } from '#modules/workflow/workflow.module.ts';
import { PollScheduler } from './poll.scheduler.ts';
import { RunRetentionJob } from './run-retention.job.ts';

@Module({
  imports: [
    // poll_schedule (ADR-0025).
    DbModule.forRoot({ name: 'scheduler', envPrefix: 'SCHEDULER' }),
    // Reads the enabled triggers, and each Action's interval and availability.
    WorkflowModule,
    CatalogModule,
    EngineModule,
  ],
  providers: [PollScheduler, RunRetentionJob],
})
export class SchedulerModule {}
