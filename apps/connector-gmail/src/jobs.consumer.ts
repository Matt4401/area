import { Controller, Logger, Module } from '@nestjs/common';
import { Payload } from '@nestjs/microservices';
import type { KeyValues, Message } from '@area/contracts';
import { connectorQueue, handleReactionJob, ReactionError } from '@area/connector-kit';
import { type Db, InjectDb } from '@area/db';
import { OnMessage } from '@area/messaging';
import { db } from './db/db.ts';
import { manifest } from './manifest.ts';

/** This connector's work queue, provisioned by its broker-bootstrap service. */
const QUEUE = connectorQueue(manifest.name);

/**
 * The REActions this connector runs, by `service.action` name: return the node's
 * data, or throw (a `ReactionError`, or an HTTP/network error `classifyError` reads).
 */
const reactions: Record<
  string,
  (job: Message<'reaction.job.v1'>['payload']) => Promise<KeyValues>
> = {};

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
   * Runs one REAction once per `runId + attempt + nodeId + try` and reports
   * its outcome (ADR-0024). Register each REAction in `reactions`.
   */
  @OnMessage(QUEUE, 'reaction.job.v1')
  onReactionJob(@Payload() message: Message<'reaction.job.v1'>): Promise<void> {
    return handleReactionJob(this.database, message.payload, (job) => {
      const run = reactions[job.reaction];
      if (!run) {
        throw new ReactionError('unknown_reaction', `${job.reaction} is not offered here`);
      }
      return run(job);
    });
  }
}

@Module({ controllers: [JobsConsumer] })
export class JobsModule {}
