import { Controller, Logger } from '@nestjs/common';
import { Payload } from '@nestjs/microservices';
import type { Message } from '@area/contracts';
import { type Db, InjectDb } from '@area/db';
import { EngineService } from './engine.service.ts';
import { CORE_QUEUES, handleOnce, OnMessage } from '@area/messaging';

/**
 * Events and job results the connectors send to the engine (ADR-0008). Each
 * message is processed once through the engine's inbox. Job results are only logged until the
 * reaction jobs issue resumes the walk from them.
 */
@Controller()
export class EngineConsumer {
  private readonly logger = new Logger('Engine');

  constructor(
    @InjectDb('engine') private readonly db: Db,
    private readonly engine: EngineService,
  ) {}

  @OnMessage(CORE_QUEUES.engine, 'event.detected.v1')
  async onEventDetected(@Payload() message: Message<'event.detected.v1'>): Promise<void> {
    await this.once(message, () => this.engine.onEventDetected(message.payload));
  }

  @OnMessage(CORE_QUEUES.engine, 'job.result.v1')
  async onJobResult(@Payload() message: Message<'job.result.v1'>): Promise<void> {
    const { runId, nodeId, status } = message.payload;
    await this.once(message, async () => {
      this.logger.log(`job result: run ${runId} ${nodeId} ${status}`);
    });
  }

  private async once(message: { id: string }, handle: () => Promise<void>): Promise<void> {
    await this.db.transaction((tx) => handleOnce(tx, message, handle));
  }
}
