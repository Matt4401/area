import { Controller, Logger, Module } from '@nestjs/common';
import { Payload } from '@nestjs/microservices';
import type { ConnectorManifest, Message } from '@area/contracts';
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
import { discordApiProvider, DiscordService } from './discord/discord.service.ts';
import { manifest } from './manifest.ts';
import { ChannelOptions } from './options.ts';
import { DiscordReactions } from './reactions/reactions.ts';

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
 * Work core sends to this connector (ADR-0008). A handler that returns acks
 * the message; the kit reports a failed REAction to the engine, which decides on retries.
 */
@Controller()
export class JobsConsumer {
  private readonly logger = new Logger('Jobs');

  constructor(
    @InjectDb(db.name) private readonly database: Db,
    private readonly tokens: TokenClient,
    private readonly reactions: DiscordReactions,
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
   * its outcome (ADR-0024).
   */
  @OnMessage(QUEUE, 'reaction.job.v1')
  onReactionJob(@Payload() message: Message<'reaction.job.v1'>): Promise<void> {
    const handlers = this.reactions.handlers;
    // `async`: a throw here must reach `handleReactionJob` as a rejection, or the job stays claimed.
    return handleReactionJob(this.database, message.payload, async (job) => {
      const run = Object.hasOwn(handlers, job.reaction) ? handlers[job.reaction] : undefined;
      if (!run) {
        throw new ReactionError('unknown_reaction', `${job.reaction} is not offered here`);
      }
      return await run(job);
    });
  }
}

@Module({
  controllers: [JobsConsumer],
  providers: [discordApiProvider, DiscordService, DiscordReactions, ChannelOptions],
})
export class JobsModule {}
