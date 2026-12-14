import { Injectable, Logger } from '@nestjs/common';
import type { KeyValues } from '@area/contracts';

export interface ReactionJob {
  runId: string;
  attempt: number;
  nodeId: string;
  userId: string;
  /** Catalogue id of the REAction, e.g. `discord.send_message`. */
  reaction: string;
  params: KeyValues;
}

/**
 * How the walk hands a reaction node to its connector. The real implementation (job message,
 * retries, dead letter) lands with the reaction jobs issue (#221).
 */
export abstract class ReactionDispatch {
  abstract dispatch(job: ReactionJob): Promise<void>;
}

/** Placeholder until #221: the node stays `running`, nothing is sent. */
@Injectable()
export class UnwiredReactionDispatch extends ReactionDispatch {
  private readonly logger = new Logger('Engine');

  dispatch(job: ReactionJob): Promise<void> {
    this.logger.warn(
      `reaction ${job.reaction} not dispatched (no dispatcher): ${job.runId} ${job.nodeId}`,
    );
    return Promise.resolve();
  }
}
