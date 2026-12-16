import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { KeyValues, Message } from '@area/contracts';
import { DiscordService } from '../discord/discord.service.ts';
import { contentOf, snowflakeOf } from '../discord/params.ts';

type Job = Message<'reaction.job.v1'>['payload'];
export type Reaction = (job: Job) => Promise<KeyValues>;

interface SentMessage {
  id: string;
  channel_id: string;
}

/**
 * The nonce of a send: the same for every try of one node of one run attempt, so Discord
 * (with `enforce_nonce`) answers the message it already created instead of posting it again
 * when a try is repeated after a crash between its call and its commit. Discord takes at most
 * 25 characters.
 */
export const nonceOf = (job: Pick<Job, 'runId' | 'attempt' | 'nodeId'>): string =>
  createHash('sha256')
    .update(`${job.runId}:${job.attempt}:${job.nodeId}`)
    .digest('base64url')
    .slice(0, 25);

/** The message body of a send. Text from a trigger (an issue title) must never ping anyone. */
const messageBody = (job: Job) => ({
  content: contentOf(job.params),
  allowed_mentions: { parse: [] },
  nonce: nonceOf(job),
  enforce_nonce: true,
});

/**
 * The Discord REActions (#282), run by the AREA bot. The kit's `handleReactionJob` runs a
 * redelivered job once; the nonce covers the gap it leaves (see `nonceOf`).
 */
@Injectable()
export class DiscordReactions {
  constructor(private readonly discord: DiscordService) {}

  /** `discord.send_message`: the bot posts in a channel. */
  readonly sendMessage: Reaction = async (job) => {
    const channelId = snowflakeOf(job.params, 'channel');
    const body = messageBody(job);
    const { api } = this.discord;
    // The message answer has no server id; the channel gives it, for the link.
    const channel = await api.request<{ guild_id?: string }>('GET', `/channels/${channelId}`);
    const sent = await api.request<SentMessage>('POST', `/channels/${channelId}/messages`, {
      body,
    });
    return {
      messageId: sent.id,
      channelId: sent.channel_id,
      url: `https://discord.com/channels/${channel.guild_id ?? '@me'}/${sent.channel_id}/${sent.id}`,
    };
  };

  /** `discord.send_dm`: the bot sends a direct message to a member. */
  readonly sendDm: Reaction = async (job) => {
    const userId = snowflakeOf(job.params, 'user');
    const body = messageBody(job);
    const { api } = this.discord;
    // Opening a DM channel is idempotent: Discord answers the existing one.
    const dm = await api.request<{ id: string }>('POST', '/users/@me/channels', {
      body: { recipient_id: userId },
    });
    const sent = await api.request<SentMessage>('POST', `/channels/${dm.id}/messages`, { body });
    return { messageId: sent.id, channelId: sent.channel_id };
  };

  /** By REAction id, as the engine names them in `reaction.job`. */
  get handlers(): Readonly<Record<string, Reaction>> {
    return {
      'discord.send_message': this.sendMessage,
      'discord.send_dm': this.sendDm,
    };
  }
}
