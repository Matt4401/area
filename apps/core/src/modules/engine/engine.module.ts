import { Module } from '@nestjs/common';
import { DbModule } from '@area/db';
import { OutboxModule } from '@area/messaging';
import { EngineConsumer } from './engine.consumer.ts';

@Module({
  imports: [
    DbModule.forRoot({ name: 'engine', envPrefix: 'ENGINE' }),
    // Publishes what the engine writes to its outbox (reaction jobs, ADR-0008).
    OutboxModule.forRoot({ db: 'engine' }),
  ],
  controllers: [EngineConsumer],
})
export class EngineModule {}
