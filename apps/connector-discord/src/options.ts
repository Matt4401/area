import { Injectable } from '@nestjs/common';
import { type OptionsContext, OptionsFor, ReactionError } from '@area/connector-kit';
import { DiscordAccess } from './discord/access.ts';
import { listChannels, serverOptions } from './discord/channels.ts';
import { DiscordService } from './discord/discord.service.ts';

/**
 * The channel picker of every node that takes a channel (#281), and the server picker. Both list
 * only the servers the user manages. The kit answers `not_connected` before calling them for a
 * user who never connected Discord.
 */
@Injectable()
export class ChannelOptions {
  constructor(
    private readonly discord: DiscordService,
    private readonly access: DiscordAccess,
  ) {}

  private servers({ token }: OptionsContext) {
    // The kit gives a token because the manifest has `auth`; a missing one is a wiring mistake.
    if (!token) throw new ReactionError('token_not_connected', 'Discord is not connected', false);
    return this.access.servers(token);
  }

  private async channels(context: OptionsContext) {
    return listChannels(this.discord.api, await this.servers(context));
  }

  @OptionsFor('discord.message_posted', 'channel')
  messagePosted(context: OptionsContext) {
    return this.channels(context);
  }

  @OptionsFor('discord.bot_mentioned', 'channel')
  botMentioned(context: OptionsContext) {
    return this.channels(context);
  }

  @OptionsFor('discord.emoji_added', 'channel')
  emojiAdded(context: OptionsContext) {
    return this.channels(context);
  }

  @OptionsFor('discord.send_message', 'channel')
  sendMessage(context: OptionsContext) {
    return this.channels(context);
  }

  @OptionsFor('discord.reply_to_message', 'channel')
  replyToMessage(context: OptionsContext) {
    return this.channels(context);
  }

  @OptionsFor('discord.send_gif', 'channel')
  sendGif(context: OptionsContext) {
    return this.channels(context);
  }

  @OptionsFor('discord.send_rich_message', 'channel')
  sendRichMessage(context: OptionsContext) {
    return this.channels(context);
  }

  @OptionsFor('discord.pin_message', 'channel')
  pinMessage(context: OptionsContext) {
    return this.channels(context);
  }

  @OptionsFor('discord.member_joined', 'server')
  async memberJoined(context: OptionsContext) {
    return serverOptions(await this.servers(context));
  }
}
