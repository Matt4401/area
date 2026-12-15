import { Controller } from '@nestjs/common';
import { Payload } from '@nestjs/microservices';
import type { Message } from '@area/contracts';
import { type Db, type DbTransaction, InjectDb } from '@area/db';
import { EngineService } from './engine.service.ts';
import { CORE_QUEUES, handleOnce, OnMessage } from '@area/messaging';

/**
 * Events and job results the connectors send to the engine (ADR-0008). Each
 * message is processed once through the engine's inbox.
 */
@Controller()
export class EngineConsumer {
  constructor(
    @InjectDb('engine') private readonly db: Db,
    private readonly engine: EngineService,
  ) {}

  @OnMessage(CORE_QUEUES.engine, 'event.detected.v1')
  async onEventDetected(@Payload() message: Message<'event.detected.v1'>): Promise<void> {
    await this.once(message, (tx) => this.engine.onEventDetected(message.payload, tx));
  }

  @OnMessage(CORE_QUEUES.engine, 'job.result.v1')
  async onJobResult(@Payload() message: Message<'job.result.v1'>): Promise<void> {
    await this.once(message, (tx) => this.engine.onJobResult(message.payload, tx));
  }

  private async once(
    message: { id: string },
    handle: (tx: DbTransaction) => Promise<void>,
  ): Promise<void> {
    await this.db.transaction((tx) => handleOnce(tx, message, handle));
  }
}
