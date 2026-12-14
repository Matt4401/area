import { Module } from '@nestjs/common';
import { DbModule } from '@area/db';
import { OutboxModule } from '@area/messaging';
import { WorkflowModule } from '#modules/workflow/workflow.module.ts';
import { EngineConsumer } from './engine.consumer.ts';
import { EngineService } from './engine.service.ts';
import { ReactionDispatch, UnwiredReactionDispatch } from './reaction-dispatch.port.ts';
import { EngineRepository } from './engine.repository.ts';

@Module({
  imports: [
    DbModule.forRoot({ name: 'engine', envPrefix: 'ENGINE' }),
    // Publishes what the engine writes to its outbox (reaction jobs, ADR-0008).
    OutboxModule.forRoot({ db: 'engine' }),
    WorkflowModule,
  ],
  controllers: [EngineConsumer],
  providers: [
    EngineRepository,
    EngineService,
    { provide: ReactionDispatch, useClass: UnwiredReactionDispatch },
  ],
})
export class EngineModule {}
