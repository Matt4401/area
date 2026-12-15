import { Module } from '@nestjs/common';
import { EngineModule } from '#modules/engine/engine.module.ts';
import { RunRetentionJob } from './run-retention.job.ts';

@Module({ imports: [EngineModule], providers: [RunRetentionJob] })
export class SchedulerModule {}
