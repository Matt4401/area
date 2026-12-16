import { Injectable } from '@nestjs/common';
import { ActionHandler, type PollFunction } from '@area/connector-kit';
import { DiscordService } from '../discord/discord.service.ts';
import { snowflakeOf } from '../discord/params.ts';
import {
  cursorFor,
  discordPoll,
  guildOf,
  isWritten,
  justBefore,
  type MessageCursor,
  messageData,
  readNewMessages,
} from './messages.ts';

/**
 * `discord.bot_mentioned`: someone writes `@Area` in a channel. Read like `message_posted`, and
 * kept when the text names the bot or the role Discord made for it, which looks the same to the
 * person typing. Answering one of the bot's messages is not a mention. `content` comes without
 * the mention, so a later node gets only what the person asked.
 */
@Injectable()
export class BotMentioned {
  constructor(private readonly discord: DiscordService) {}

  @ActionHandler('discord.bot_mentioned')
  readonly poll: PollFunction = discordPoll(async ({ params, cursor, enabledAt, maxEvents }) => {
    const channelId = snowflakeOf(params, 'channel');
    const { api } = this.discord;
    const state: MessageCursor = cursorFor(cursor, channelId) ?? {
      channelId,
      guildId: await guildOf(api, channelId),
      lastMessageId: justBefore(enabledAt),
    };
    const botId = await this.discord.botUserId();
    const roleId = state.guildId && (await this.discord.botRoleId(state.guildId));
    const mentions = [`<@${botId}>`, `<@!${botId}>`, ...(roleId ? [`<@&${roleId}>`] : [])];
    return readNewMessages(
      api,
      state,
      maxEvents,
      (m) =>
        m.author.id !== botId && isWritten(m) && mentions.some((text) => m.content.includes(text)),
      (m) => ({
        key: `message:${m.id}`,
        data: {
          ...messageData(m, state),
          content: mentions
            .reduce((text, mention) => text.replaceAll(mention, ''), m.content)
            .trim(),
        },
      }),
    );
  });
}
