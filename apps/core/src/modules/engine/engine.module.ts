import { Module } from '@nestjs/common';
import { DbModule } from '@area/db';
import { OutboxModule } from '@area/messaging';
import { WorkflowModule } from '#modules/workflow/workflow.module.ts';
import { EngineConsumer } from './engine.consumer.ts';
import { EngineService } from './engine.service.ts';
import { EngineRepository } from './engine.repository.ts';
import { EngineRetention } from './engine.retention.ts';
import { RunHistoryRepository } from './run-history.repository.ts';
import { RunHistoryService } from './run-history.service.ts';
import { RunsController } from './runs.controller.ts';

@Module({
  imports: [
    DbModule.forRoot({ name: 'engine', envPrefix: 'ENGINE' }),
    // Publishes what the engine writes to its outbox (reaction jobs, ADR-0008).
    OutboxModule.forRoot({ db: 'engine' }),
    WorkflowModule,
  ],
  controllers: [EngineConsumer, RunsController],
  providers: [
    EngineRepository,
    EngineRetention,
    EngineService,
    RunHistoryRepository,
    RunHistoryService,
  ],
  exports: [EngineRetention],
})
export class EngineModule {}
