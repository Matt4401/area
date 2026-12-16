import { Controller, Module } from '@nestjs/common';
import { Payload } from '@nestjs/microservices';
import type { KeyValues, Message } from '@area/contracts';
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
import { EmailReceived } from './actions/email-received.ts';
import { db } from './db/db.ts';
import { gmailApiProvider, GmailService } from './gmail/gmail.service.ts';
import { manifest } from './manifest.ts';
import { LabelOptions } from './options.ts';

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
 * the message; the kit reports a failed REAction to the engine, which decides on retries.
 */
@Controller()
export class JobsConsumer {
  private readonly triggers: Readonly<Record<string, PollFunction>>;

  constructor(
    @InjectDb(db.name) private readonly database: Db,
    private readonly tokens: TokenClient,
    emailReceived: EmailReceived,
  ) {
    this.triggers = { 'gmail.email_received': emailReceived.poll };
  }

  /**
   * Polls one trigger; each new occurrence goes to the engine once, as `event.detected`.
   * Always acked: a failed poll is not retried, the next tick is (ADR-0025).
   */
  @OnMessage(QUEUE, 'poll.tick.v1')
  async onPollTick(@Payload() message: Message<'poll.tick.v1'>): Promise<void> {
    const { action } = message.payload;
    await handlePollTick(this.database, message.payload, {
      poll: Object.hasOwn(this.triggers, action) ? this.triggers[action] : undefined,
      tokens: this.tokens,
    });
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

@Module({
  controllers: [JobsConsumer],
  providers: [gmailApiProvider, GmailService, EmailReceived, LabelOptions],
})
export class JobsModule {}
