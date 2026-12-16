import { Controller, Module } from '@nestjs/common';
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
import { IssueOpened } from './actions/issue-opened.ts';
import { db } from './db/db.ts';
import { githubApiProvider, GitHubService } from './github/github.service.ts';
import { manifest } from './manifest.ts';
import { RepositoryOptions } from './options.ts';
import { GitHubReactions } from './reactions/reactions.ts';

/** This connector's work queue, provisioned by its broker-bootstrap service. */
const QUEUE = connectorQueue(manifest.name);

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
    issueOpened: IssueOpened,
    private readonly reactions: GitHubReactions,
  ) {
    this.triggers = { 'github.issue_opened': issueOpened.poll };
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
  providers: [githubApiProvider, GitHubService, IssueOpened, GitHubReactions, RepositoryOptions],
})
export class JobsModule {}
