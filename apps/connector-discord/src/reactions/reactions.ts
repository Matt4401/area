import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ReactionError } from '@area/connector-kit';
import type { KeyValues, Message } from '@area/contracts';
import { DiscordService } from '../discord/discord.service.ts';
import {
  contentOf,
  limitedTextOf,
  MAX_CARD_TEXT,
  MAX_CARD_TITLE,
  MAX_CONTENT,
  optionalUrlOf,
  snowflakeOf,
} from '../discord/params.ts';
import { GifSearch } from '../gifs/klipy.ts';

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

/** The colors of a card, by the value the manifest offers. */
const CARD_COLORS: Readonly<Record<string, number>> = {
  blue: 0x5865f2,
  green: 0x57f287,
  yellow: 0xfee75c,
  red: 0xed4245,
  gray: 0x95a5a6,
};

/** The message body of a send. Text from a trigger (an issue title) must never ping anyone. */
const messageBody = (
  job: Job,
  message: { content?: string; embeds?: object[]; message_reference?: object },
) => ({
  ...message,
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
  constructor(
    private readonly discord: DiscordService,
    private readonly gifs: GifSearch,
  ) {}

  /** Posts in a server's channel and answers what later nodes can use. */
  private async post(channelId: string, body: ReturnType<typeof messageBody>) {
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
  }

  /** `discord.send_message`: the bot posts in a channel. */
  readonly sendMessage: Reaction = async (job) => {
    const channelId = snowflakeOf(job.params, 'channel');
    return this.post(channelId, messageBody(job, { content: contentOf(job.params) }));
  };

  /** `discord.reply_to_message`: answers a message of the channel, without notifying its author. */
  readonly replyToMessage: Reaction = async (job) => {
    const channelId = snowflakeOf(job.params, 'channel');
    const body = messageBody(job, {
      content: contentOf(job.params),
      message_reference: { message_id: snowflakeOf(job.params, 'messageId') },
    });
    return this.post(channelId, body);
  };

  /**
   * `discord.send_gif`: a GIF found by keyword, or the one behind a link. A link is posted as
   * text, and Discord shows its preview: it may be a page (KLIPY, Tenor) as well as a file.
   */
  readonly sendGif: Reaction = async (job) => {
    const channelId = snowflakeOf(job.params, 'channel');
    const text = limitedTextOf(job.params, 'content', MAX_CONTENT);
    const gif = limitedTextOf(job.params, 'gif', MAX_CONTENT);
    if (gif === '') throw new ReactionError('invalid_parameter', 'gif is required', false);

    if (/^https?:/i.test(gif)) {
      const gifUrl = optionalUrlOf(job.params, 'gif')!;
      const content = contentOf({ content: text ? `${text}\n${gifUrl}` : gifUrl });
      return { ...(await this.post(channelId, messageBody(job, { content }))), gifUrl };
    }
    const seed = createHash('sha256').update(nonceOf(job)).digest().readUInt32BE(0);
    const gifUrl = await this.gifs.find(gif, seed);
    const body = messageBody(job, {
      ...(text ? { content: text } : {}),
      embeds: [{ image: { url: gifUrl }, footer: { text: 'Powered by KLIPY' } }],
    });
    return { ...(await this.post(channelId, body)), gifUrl };
  };

  /** `discord.send_rich_message`: a card with a title, a text, a color, a link and an image. */
  readonly sendRichMessage: Reaction = async (job) => {
    const { params } = job;
    const channelId = snowflakeOf(params, 'channel');
    const title = limitedTextOf(params, 'title', MAX_CARD_TITLE);
    if (title === '') throw new ReactionError('invalid_parameter', 'title is required', false);
    const description = limitedTextOf(params, 'content', MAX_CARD_TEXT);
    const colorName = limitedTextOf(params, 'color', 20);
    const color = Object.hasOwn(CARD_COLORS, colorName) ? CARD_COLORS[colorName] : undefined;
    if (colorName !== '' && color === undefined) {
      throw new ReactionError('invalid_parameter', 'color is not one of the choices', false);
    }
    const url = optionalUrlOf(params, 'link');
    const image = optionalUrlOf(params, 'image');
    const embed = {
      title,
      ...(description ? { description } : {}),
      ...(color === undefined ? {} : { color }),
      ...(url ? { url } : {}),
      ...(image ? { image: { url: image } } : {}),
    };
    return this.post(channelId, messageBody(job, { embeds: [embed] }));
  };

  /** `discord.pin_message`: pins a message of the channel. Pinning it twice changes nothing. */
  readonly pinMessage: Reaction = async (job) => {
    const channelId = snowflakeOf(job.params, 'channel');
    const messageId = snowflakeOf(job.params, 'messageId');
    await this.discord.api.request('PUT', `/channels/${channelId}/messages/pins/${messageId}`);
    return { messageId, channelId };
  };

  /** `discord.send_dm`: the bot sends a direct message to a member. */
  readonly sendDm: Reaction = async (job) => {
    const userId = snowflakeOf(job.params, 'user');
    const body = messageBody(job, { content: contentOf(job.params) });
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
      'discord.reply_to_message': this.replyToMessage,
      'discord.send_gif': this.sendGif,
      'discord.send_rich_message': this.sendRichMessage,
      'discord.pin_message': this.pinMessage,
    };
  }
}
