import { Injectable } from '@nestjs/common';
import { ActionHandler, type PollFunction } from '@area/connector-kit';
import { DiscordService } from '../discord/discord.service.ts';
import { optionalTextOf, snowflakeOf } from '../discord/params.ts';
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
 * `discord.message_posted`: a new message in a channel, polled through the kit's `handlePollTick`
 * (#283, ADR-0025). The kit locks the trigger, drops keys it already emitted (`message:<id>`)
 * and stores the cursor this returns.
 *
 * Discord ids grow with time, so `?after=<last id>` reads only what is new, and the first poll,
 * or a poll after the kit reset the cursor, starts from the id of `enabledAt`: no message
 * posted before the workflow was enabled fires. The bot's own messages are never reported, so a
 * workflow that answers in the channel it watches cannot loop on itself.
 */
@Injectable()
export class MessagePosted {
  constructor(private readonly discord: DiscordService) {}

  @ActionHandler('discord.message_posted')
  readonly poll: PollFunction = discordPoll(async ({ params, cursor, enabledAt, maxEvents }) => {
    const channelId = snowflakeOf(params, 'channel');
    const prefix = optionalTextOf(params, 'prefix');
    const { api } = this.discord;
    // First poll, a reset, or the trigger now watches another channel: start at `enabledAt`.
    const state: MessageCursor = cursorFor(cursor, channelId) ?? {
      channelId,
      guildId: await guildOf(api, channelId),
      lastMessageId: justBefore(enabledAt),
    };
    const botId = await this.discord.botUserId();
    return readNewMessages(
      api,
      state,
      maxEvents,
      (m) => m.author.id !== botId && isWritten(m) && m.content.trimStart().startsWith(prefix),
      (m) => ({ key: `message:${m.id}`, data: messageData(m, state) }),
    );
  });
}
