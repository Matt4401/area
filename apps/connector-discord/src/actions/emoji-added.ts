import { Injectable } from '@nestjs/common';
import { ActionHandler, type PollFunction, ReactionError } from '@area/connector-kit';
import type { KeyValues } from '@area/contracts';
import { DiscordService } from '../discord/discord.service.ts';
import { compareSnowflakes, snowflakeOf } from '../discord/params.ts';
import {
  type DiscordMessage,
  discordPoll,
  guildOf,
  isWritten,
  justBefore,
  messageData,
} from './messages.ts';

/** How many of the channel's latest messages are watched: one page of Discord's answer. */
const WATCHED_MESSAGES = 100;
/** Ids kept in the cursor, well over the ones that can still be in the watched page. */
const MAX_SEEN = 500;

/** What `discord.emoji_added` keeps between polls. */
export interface EmojiCursor {
  readonly channelId: string;
  readonly guildId: string | null;
  readonly emoji: string;
  /** Older messages are ignored: one that comes back into the page after a deletion is not new. */
  readonly oldest: string;
  /** Messages that already had the emoji. */
  readonly seen: readonly string[];
}

/** Emoji keyboards may or may not add this invisible character, and Discord too. */
const bare = (emoji: string) => emoji.replaceAll('️', '');

/** An emoji as typed: `✅`, or a server's own as `:name:` or `<:name:id>`. */
function emojiOf(params: KeyValues): string {
  const value = params.emoji;
  const text = typeof value === 'string' ? value.trim() : '';
  const custom = /^<?a?:(\w{2,32}):(?:\d{17,20}>)?$/.exec(text);
  const emoji = custom?.[1] ?? bare(text);
  if (emoji === '' || emoji.length > 64) {
    throw new ReactionError('invalid_parameter', 'emoji is required', false);
  }
  return emoji;
}

/** How many people, the bot aside, put the emoji on the message. */
const countOf = (message: DiscordMessage, emoji: string): number => {
  const reaction = message.reactions?.find((r) => bare(r.emoji.name ?? '') === emoji);
  return reaction ? reaction.count - (reaction.me ? 1 : 0) : 0;
};

const isCursor = (value: unknown): value is EmojiCursor => {
  const c = value as Partial<EmojiCursor> | null;
  return (
    typeof c?.channelId === 'string' &&
    typeof c.emoji === 'string' &&
    typeof c.oldest === 'string' &&
    /^\d+$/.test(c.oldest) &&
    (c.guildId === null || typeof c.guildId === 'string') &&
    Array.isArray(c.seen) &&
    c.seen.every((id) => typeof id === 'string' && /^\d+$/.test(id))
  );
};

/**
 * `discord.emoji_added`: a message gets a given emoji, for example a check mark to approve it.
 * Fires once per message, whoever adds the emoji next. The bot's own messages count, so people
 * can approve what a workflow posted.
 *
 * Discord gives no date for a reaction, so each poll compares the channel's latest messages with
 * the ones that already had the emoji. On the first poll, a message posted before `enabledAt`
 * that has it is taken as already done: nothing older than the workflow may fire (ADR-0025).
 */
@Injectable()
export class EmojiAdded {
  constructor(private readonly discord: DiscordService) {}

  @ActionHandler('discord.emoji_added')
  readonly poll: PollFunction = discordPoll(async ({ params, cursor, enabledAt, maxEvents }) => {
    const channelId = snowflakeOf(params, 'channel');
    const emoji = emojiOf(params);
    const { api } = this.discord;
    const known =
      isCursor(cursor) && cursor.channelId === channelId && cursor.emoji === emoji
        ? cursor
        : undefined;
    const guildId = known ? known.guildId : await guildOf(api, channelId);

    const latest = (
      await api.request<DiscordMessage[]>('GET', `/channels/${channelId}/messages`, {
        query: { limit: WATCHED_MESSAGES },
      })
    ).sort((a, b) => compareSnowflakes(a.id, b.id));
    const marked = latest.filter((m) => isWritten(m) && countOf(m, emoji) > 0);

    const start = justBefore(enabledAt);
    const oldest =
      known?.oldest ?? (latest.length < WATCHED_MESSAGES ? '0' : (latest[0]?.id ?? '0'));
    const seen = new Set(
      known?.seen ?? marked.filter((m) => compareSnowflakes(m.id, start) <= 0).map((m) => m.id),
    );
    const fresh = marked
      .filter((m) => !seen.has(m.id) && compareSnowflakes(m.id, oldest) >= 0)
      .slice(0, maxEvents);
    for (const message of fresh) seen.add(message.id);

    const next: EmojiCursor = {
      channelId,
      guildId,
      emoji,
      oldest,
      seen: [...seen].sort(compareSnowflakes).slice(-MAX_SEEN),
    };
    return {
      events: fresh.map((m) => ({
        key: `emoji:${emoji}:${m.id}`,
        data: { emoji, count: countOf(m, emoji), ...messageData(m, { channelId, guildId }) },
      })),
      cursor: next,
    };
  });
}
