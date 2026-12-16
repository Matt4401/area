import {
  PollError,
  type PolledEvent,
  type PollFunction,
  type PollResult,
  ReactionError,
} from '@area/connector-kit';
import { DiscordError, type DiscordApi } from '../discord/api.ts';
import { compareSnowflakes, snowflakeAt } from '../discord/params.ts';

/** What the Actions read of a Discord message. */
export interface DiscordMessage {
  id: string;
  /** 0 is a plain message, 19 a reply, 7 a member who joined; the rest are system messages. */
  type: number;
  content: string;
  timestamp: string;
  author: { id: string; username: string; global_name?: string | null; bot?: boolean };
  reactions?: { count: number; me: boolean; emoji: { id: string | null; name: string | null } }[];
}

/** Where an Action that reads new messages stopped, in the kit's `trigger_cursors`. */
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

/** Written by a person or a bot, as opposed to a system message (join, pin, boost). */
export const isWritten = (message: DiscordMessage): boolean => USER_MESSAGE_TYPES.has(message.type);

export const authorName = ({ author }: DiscordMessage): string =>
  author.global_name || author.username;

/** The keys every Action about a written message publishes. */
export const messageData = (
  message: DiscordMessage,
  channel: { readonly channelId: string; readonly guildId: string | null },
) => ({
  content: message.content,
  author: authorName(message),
  authorId: message.author.id,
  messageId: message.id,
  url: `https://discord.com/channels/${channel.guildId ?? '@me'}/${channel.channelId}/${message.id}`,
  postedAt: message.timestamp,
});

const isCursor = (value: unknown): value is MessageCursor => {
  const c = value as Partial<MessageCursor> | null;
  return (
    typeof c?.channelId === 'string' &&
    typeof c.lastMessageId === 'string' &&
    /^\d+$/.test(c.lastMessageId) &&
    (c.guildId === null || typeof c.guildId === 'string')
  );
};

/** The stored cursor when it is about this channel, else undefined: the Action starts over. */
export const cursorFor = (cursor: unknown, channelId: string): MessageCursor | undefined =>
  isCursor(cursor) && cursor.channelId === channelId ? cursor : undefined;

/** Discord ids grow with time: this one is just below every message posted from `enabledAt` on. */
export const justBefore = (enabledAt: Date): string =>
  (BigInt(snowflakeAt(enabledAt)) - 1n).toString();

/** The server of a channel, or null. */
export async function guildOf(api: DiscordApi, channelId: string): Promise<string | null> {
  const channel = await api.request<{ guild_id?: string }>('GET', `/channels/${channelId}`);
  return channel.guild_id ?? null;
}

/**
 * Reads what was posted after the cursor, oldest first, and reports the messages `wanted` keeps.
 * The cursor moves past a message only once it is emitted or filtered out, so the `maxEvents`
 * cap loses nothing.
 */
export async function readNewMessages(
  api: DiscordApi,
  state: MessageCursor,
  maxEvents: number,
  wanted: (message: DiscordMessage) => boolean,
  eventOf: (message: DiscordMessage) => PolledEvent,
): Promise<PollResult> {
  const events: PolledEvent[] = [];
  let last = state.lastMessageId;
  pages: for (let page = 0; page < MAX_PAGES; page++) {
    const found = await api.request<DiscordMessage[]>(
      'GET',
      `/channels/${state.channelId}/messages`,
      { query: { after: last, limit: PAGE_SIZE } },
    );
    // Discord answers newest first: walk them oldest first, as they were posted.
    const sorted = found
      .filter((m) => compareSnowflakes(m.id, last) > 0)
      .sort((a, b) => compareSnowflakes(a.id, b.id));
    for (const message of sorted) {
      if (wanted(message)) {
        if (events.length >= maxEvents) break pages;
        events.push(eventOf(message));
      }
      last = message.id;
    }
    if (found.length < PAGE_SIZE) break;
  }
  const next: MessageCursor = { ...state, lastMessageId: last };
  return { events, cursor: next };
}

/**
 * Reports a Discord failure as the kit's poll error: its code, and on a 429 how long the kit
 * skips the ticks of this trigger (ADR-0025). Only a refused user token gets a `status` of 401,
 * which reports the connection as rejected: a refused bot token says nothing about the user.
 */
export async function asPoll<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof DiscordError) {
      throw new PollError(err.code, err.message, {
        retryAfterMs: err.retryAfterMs,
        ...(err.code === 'token_revoked' ? { status: 401 } : {}),
      });
    }
    if (err instanceof ReactionError) throw new PollError(err.code, err.message);
    throw err;
  }
}

/** A poll function whose Discord failures are reported by `asPoll`. */
export const discordPoll =
  (poll: PollFunction): PollFunction =>
  (context) =>
    asPoll(() => poll(context));
