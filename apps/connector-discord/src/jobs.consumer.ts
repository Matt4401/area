import { Controller, Logger, Module } from '@nestjs/common';
import { Payload } from '@nestjs/microservices';
import type { ConnectorManifest, KeyValues, Message } from '@area/contracts';
import {
  connectorQueue,
  handlePollTick,
  handleReactionJob,
  type PollFunction,
  ReactionError,
  TokenClient,
} from '@area/connector-kit';
import { type Db, InjectDb } from '@area/db';
import { OnMessage } from '@area/messaging';
import { db } from './db/db.ts';
import { manifest } from './manifest.ts';

/** This connector's work queue, provisioned by its broker-bootstrap service. */
const QUEUE = connectorQueue(manifest.name);
/** Only a service users connect has tokens to ask for. */
const needsToken = (manifest.auth as ConnectorManifest['auth']).type === 'oauth2';

/**
 * The Actions this connector polls, by `service.action` name: return the new events, oldest
 * first and at most `maxEvents`, each with a key that identifies it for good, and the cursor
 * to start from next time (ADR-0025). Throw a `PollError` (or an HTTP error with `status`) on
 * failure: the cursor stays put.
 */
const triggers: Record<string, PollFunction> = {};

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

  constructor(
    @InjectDb(db.name) private readonly database: Db,
    private readonly tokens: TokenClient,
  ) {}

  /**
   * Polls one trigger; each new occurrence goes to the engine once, as `event.detected`.
   * Always acked: a failed poll is not retried, the next tick is (ADR-0025).
   */
  @OnMessage(QUEUE, 'poll.tick.v1')
  async onPollTick(@Payload() message: Message<'poll.tick.v1'>): Promise<void> {
    const outcome = await handlePollTick(this.database, message.payload, {
      poll: triggers[message.payload.action],
      tokens: needsToken ? this.tokens : undefined,
    });
    this.logger.debug(`${message.payload.action}: ${outcome.status}`);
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
