import { Controller, Logger, Module } from '@nestjs/common';
import { Payload } from '@nestjs/microservices';
import type { Message } from '@area/contracts';
import { connectorQueue } from '@area/connector-kit';
import { type Db, InjectDb } from '@area/db';
import { CORE_QUEUES, enqueue, handleOnce, OnMessage } from '@area/messaging';
import { db } from './db/db.ts';
import { manifest } from './manifest.ts';

/** This connector's work queue, provisioned by its broker-bootstrap service. */
const QUEUE = connectorQueue(manifest.name);

/**
 * Work core sends to this connector (ADR-0008). A handler that returns acks
 * the message; one that throws a `MessageFailure` gets it retried or
 * dead-lettered. Replace the bodies once the manifest declares Actions and
 * REActions (epics #36, #37).
 */
@Controller()
export class JobsConsumer {
  private readonly logger = new Logger('Jobs');

  constructor(@InjectDb(db.name) private readonly database: Db) {}

  /** Polls one trigger; new occurrences go to the engine as `event.detected`. */
  @OnMessage(QUEUE, 'poll.tick.v1')
  onPollTick(@Payload() message: Message<'poll.tick.v1'>): void {
    this.logger.warn(`no Action ${message.payload.action}: tick ignored`);
  }

  /**
   * Runs one REAction once (inbox) and reports its outcome through the outbox,
   * in the same transaction: a redelivered job is never run twice.
   */
  @OnMessage(QUEUE, 'reaction.job.v1')
  async onReactionJob(@Payload() message: Message<'reaction.job.v1'>): Promise<void> {
    const { runId, attempt, try: tryNumber, nodeId, reaction } = message.payload;
    const startedAt = new Date().toISOString();
    await this.database.transaction((tx) =>
      handleOnce(tx, message, (tx) =>
        enqueue(tx, CORE_QUEUES.engine, {
          id: crypto.randomUUID(),
          type: 'job.result',
          version: 1,
          occurredAt: new Date().toISOString(),
          payload: {
            runId,
            attempt,
            try: tryNumber,
            nodeId,
            startedAt,
            durationMs: 0,
            status: 'failed',
            error: {
              code: 'unknown_reaction',
              message: `${reaction} is not offered here`,
              retryable: false,
            },
          },
        }),
      ),
    );
  }
}

@Module({ controllers: [JobsConsumer] })
export class JobsModule {}
