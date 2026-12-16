import { Injectable } from '@nestjs/common';
import { ActionHandler, PollError, type PollFunction } from '@area/connector-kit';
import { DiscordService } from '../discord/discord.service.ts';
import { snowflakeOf } from '../discord/params.ts';
import {
  authorName,
  cursorFor,
  discordPoll,
  justBefore,
  type MessageCursor,
  readNewMessages,
} from './messages.ts';

interface Guild {
  name: string;
  system_channel_id: string | null;
  system_channel_flags: number;
}

/** The type of the welcome message Discord posts by itself. */
const USER_JOIN = 7;
/** `system_channel_flags` bit: the server turned welcome messages off. */
const SUPPRESS_JOIN_NOTIFICATIONS = 1;

/**
 * `discord.member_joined`: someone joins a server. Listing members needs a privileged intent, so
 * this reads the welcome message Discord posts in the server's system channel. A server without
 * one fails with `welcome_messages_off` instead of staying silent. Bots are not members.
 */
@Injectable()
export class MemberJoined {
  constructor(private readonly discord: DiscordService) {}

  @ActionHandler('discord.member_joined')
  readonly poll: PollFunction = discordPoll(async ({ params, cursor, enabledAt, maxEvents }) => {
    const guildId = snowflakeOf(params, 'server');
    const { api } = this.discord;
    // Asked at every poll: the server can move or turn off its welcome messages at any time.
    const guild = await api.request<Guild>('GET', `/guilds/${guildId}`);
    const channelId = guild.system_channel_id;
    if (!channelId || guild.system_channel_flags & SUPPRESS_JOIN_NOTIFICATIONS) {
      throw new PollError('welcome_messages_off', 'the server posts no welcome message');
    }
    const state: MessageCursor = cursorFor(cursor, channelId) ?? {
      channelId,
      guildId,
      lastMessageId: justBefore(enabledAt),
    };
    return readNewMessages(
      api,
      state,
      maxEvents,
      (m) => m.type === USER_JOIN && m.author.bot !== true,
      (m) => ({
        key: `member:${m.id}`,
        data: {
          member: authorName(m),
          memberId: m.author.id,
          server: guild.name,
          joinedAt: m.timestamp,
        },
      }),
    );
  });
}
