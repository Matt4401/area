import { Controller, Logger, Module } from '@nestjs/common';
import { Payload } from '@nestjs/microservices';
import type { Message } from '@area/contracts';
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
import { BotMentioned } from './actions/bot-mentioned.ts';
import { EmojiAdded } from './actions/emoji-added.ts';
import { MemberJoined } from './actions/member-joined.ts';
import { MessagePosted } from './actions/message-posted.ts';
import { discordPoll } from './actions/messages.ts';
import { db } from './db/db.ts';
import { DiscordAccess } from './discord/access.ts';
import { discordApiProvider, DiscordService } from './discord/discord.service.ts';
import { gifSearchProvider } from './gifs/klipy.provider.ts';
import { manifest } from './manifest.ts';
import { ChannelOptions } from './options.ts';
import { DiscordReactions } from './reactions/reactions.ts';

/** This connector's work queue, provisioned by its broker-bootstrap service. */
const QUEUE = connectorQueue(manifest.name);

/**
 * Work core sends to this connector (ADR-0008). A handler that returns acks
 * the message; the kit reports a failed REAction to the engine, which decides on retries.
 */
@Controller()
export class JobsConsumer {
  private readonly logger = new Logger('Jobs');
  /** The Actions this connector polls, by `service.action` name (ADR-0025). */
  private readonly triggers: Readonly<Record<string, PollFunction>>;

  constructor(
    @InjectDb(db.name) private readonly database: Db,
    private readonly tokens: TokenClient,
    private readonly access: DiscordAccess,
    private readonly reactions: DiscordReactions,
    messagePosted: MessagePosted,
    botMentioned: BotMentioned,
    emojiAdded: EmojiAdded,
    memberJoined: MemberJoined,
  ) {
    // Every poll goes through the access check first, whatever the Action.
    const guarded = (poll: PollFunction) => discordPoll(this.access.guard(poll));
    this.triggers = {
      'discord.message_posted': guarded(messagePosted.poll),
      'discord.bot_mentioned': guarded(botMentioned.poll),
      'discord.emoji_added': guarded(emojiAdded.poll),
      'discord.member_joined': guarded(memberJoined.poll),
    };
  }

  /**
   * Polls one trigger; each new occurrence goes to the engine once, as `event.detected`.
   * Always acked: a failed poll is not retried, the next tick is (ADR-0025).
   */
  @OnMessage(QUEUE, 'poll.tick.v1')
  async onPollTick(@Payload() message: Message<'poll.tick.v1'>): Promise<void> {
    const outcome = await handlePollTick(this.database, message.payload, {
      poll: Object.hasOwn(this.triggers, message.payload.action)
        ? this.triggers[message.payload.action]
        : undefined,
      tokens: this.tokens,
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
      await this.access.checkJob(job.userId, job.params);
      return await run(job);
    });
  }
}

@Module({
  controllers: [JobsConsumer],
  providers: [
    discordApiProvider,
    gifSearchProvider,
    DiscordService,
    DiscordAccess,
    MessagePosted,
    BotMentioned,
    EmojiAdded,
    MemberJoined,
    DiscordReactions,
    ChannelOptions,
  ],
})
export class JobsModule {}
