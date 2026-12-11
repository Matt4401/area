import { Controller, Logger } from '@nestjs/common';
import { Payload } from '@nestjs/microservices';
import type { Message } from '@area/contracts';
import { type Db, InjectDb } from '@area/db';
import { CORE_QUEUES, handleOnce, OnMessage } from '@area/messaging';

/**
 * Events and job results the connectors send to the engine (ADR-0008). Each
 * message is processed once through the engine's inbox; running workflows
 * belongs to the engine's own issue, so they are only logged for now.
 */
@Controller()
export class EngineConsumer {
  private readonly logger = new Logger('Engine');

  constructor(@InjectDb('engine') private readonly db: Db) {}

  @OnMessage(CORE_QUEUES.engine, 'event.detected.v1')
  async onEventDetected(@Payload() message: Message<'event.detected.v1'>): Promise<void> {
    await this.once(message, () => {
      this.logger.log(`event detected: trigger ${message.payload.triggerId}`);
    });
  }

  @OnMessage(CORE_QUEUES.engine, 'job.result.v1')
  async onJobResult(@Payload() message: Message<'job.result.v1'>): Promise<void> {
    const { runId, nodeId, status } = message.payload;
    await this.once(message, () => {
      this.logger.log(`job result: run ${runId} ${nodeId} ${status}`);
    });
  }

  private async once(message: { id: string }, handle: () => void): Promise<void> {
    await this.db.transaction((tx) =>
      handleOnce(tx, message, async () => {
        handle();
      }),
    );
  }
}
