import { Injectable } from '@nestjs/common';
import { PollError, type PolledEvent, type PollFunction, ReactionError } from '@area/connector-kit';
import { DiscordError } from '../discord/api.ts';
import { DiscordService } from '../discord/discord.service.ts';
import { compareSnowflakes, optionalTextOf, snowflakeAt, snowflakeOf } from '../discord/params.ts';

export interface DiscordMessage {
  id: string;
  /** 0 is a plain message, 19 a reply; the rest are system messages (joins, pins, boosts). */
  type: number;
  content: string;
  timestamp: string;
  author: { id: string; username: string; global_name?: string | null };
}

/** What `discord.message_posted` keeps between polls, in the kit's `trigger_cursors`. */
export interface MessageCursor {
  readonly channelId: string;
  /** The channel's server, for message links; null outside a server. */
  readonly guildId: string | null;
  /** Snowflake of the last message read, as text: it does not fit a 53-bit number. */
  readonly lastMessageId: string;
}

const USER_MESSAGE_TYPES = new Set([0, 19]);
const PAGE_SIZE = 100;
/** Pages read in one poll; the rest is read from the cursor at the next tick, never lost. */
const MAX_PAGES = 5;

const isCursor = (value: unknown): value is MessageCursor => {
  const c = value as Partial<MessageCursor> | null;
  return (
    typeof c?.channelId === 'string' &&
    typeof c.lastMessageId === 'string' &&
    /^\d+$/.test(c.lastMessageId) &&
    (c.guildId === null || typeof c.guildId === 'string')
  );
};

/** The event of one message: the keys `discord.message_posted` declares in the manifest. */
export const messageEvent = (message: DiscordMessage, cursor: MessageCursor): PolledEvent => ({
  key: `message:${message.id}`,
  data: {
    content: message.content,
    author: message.author.global_name || message.author.username,
    authorId: message.author.id,
    messageId: message.id,
    url: `https://discord.com/channels/${cursor.guildId ?? '@me'}/${cursor.channelId}/${message.id}`,
    postedAt: message.timestamp,
  },
});

/**
 * A Discord failure as the kit's poll error: its code, and on a 429 how long the kit skips the
 * ticks of this trigger (ADR-0025). Never a `status`: the bot token is not a user's token, so a
 * 401 must not report anyone's connection as rejected.
 */
function pollErrorOf(err: unknown): unknown {
  if (err instanceof DiscordError) {
    return new PollError(err.code, err.message, { retryAfterMs: err.retryAfterMs });
  }
  if (err instanceof ReactionError) return new PollError(err.code, err.message);
  return err;
}

/**
 * `discord.message_posted`: a new message in a channel, polled through the kit's `handlePollTick`
 * (#283, ADR-0025). The kit locks the trigger, drops keys it already emitted (`message:<id>`)
 * and stores the cursor this returns.
 *
 * Discord ids grow with time, so `?after=<last id>` reads only what is new, and the first poll,
 * or a poll after the kit reset the cursor, starts from the id of `enabledAt`: no message
 * posted before the workflow was enabled fires. The bot's own messages are never reported, so a
 * workflow that answers in the channel it watches cannot loop on itself. The cursor moves past
 * a message only once it is emitted or filtered out, so the `maxEvents` cap loses nothing.
 */
@Injectable()
export class MessagePosted {
  constructor(private readonly discord: DiscordService) {}

  readonly poll: PollFunction = async ({ params, cursor, enabledAt, maxEvents }) => {
    try {
      return await this.read(params, cursor, enabledAt, maxEvents);
    } catch (err) {
      throw pollErrorOf(err);
    }
  };

  private async read(
    params: Parameters<PollFunction>[0]['params'],
    cursor: unknown,
    enabledAt: Date,
    maxEvents: number,
  ) {
    const channelId = snowflakeOf(params, 'channel');
    const prefix = optionalTextOf(params, 'prefix');
    const { api } = this.discord;

    let state: MessageCursor;
    if (isCursor(cursor) && cursor.channelId === channelId) {
      state = cursor;
    } else {
      // First poll, a reset, or the trigger now watches another channel: start at `enabledAt`.
      const channel = await api.request<{ guild_id?: string }>('GET', `/channels/${channelId}`);
      const justBefore = (BigInt(snowflakeAt(enabledAt)) - 1n).toString();
      state = { channelId, guildId: channel.guild_id ?? null, lastMessageId: justBefore };
    }

    const botId = await this.discord.botUserId();
    const events: PolledEvent[] = [];
    let last = state.lastMessageId;
    pages: for (let page = 0; page < MAX_PAGES; page++) {
      const found = await api.request<DiscordMessage[]>('GET', `/channels/${channelId}/messages`, {
        query: { after: last, limit: PAGE_SIZE },
      });
      // Discord answers newest first: walk them oldest first, as they were posted.
      const sorted = found
        .filter((m) => compareSnowflakes(m.id, last) > 0)
        .sort((a, b) => compareSnowflakes(a.id, b.id));
      for (const message of sorted) {
        const wanted =
          message.author.id !== botId &&
          USER_MESSAGE_TYPES.has(message.type) &&
          message.content.trimStart().startsWith(prefix);
        if (wanted && events.length >= maxEvents) break pages;
        if (wanted) events.push(messageEvent(message, state));
        last = message.id;
      }
      if (found.length < PAGE_SIZE) break;
    }
    const next: MessageCursor = { ...state, lastMessageId: last };
    return { events, cursor: next };
  }
}
