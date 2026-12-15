import { Injectable } from '@nestjs/common';
import { OptionsFor } from '@area/connector-kit';
import { listChannels, listServers } from './discord/channels.ts';
import { DiscordService } from './discord/discord.service.ts';

/** The channel picker of every node that takes a channel (#281), and the server picker. */
@Injectable()
export class ChannelOptions {
  constructor(private readonly discord: DiscordService) {}

  @OptionsFor('discord.message_posted', 'channel')
  messagePosted() {
    return listChannels(this.discord.api);
  }

  @OptionsFor('discord.bot_mentioned', 'channel')
  botMentioned() {
    return listChannels(this.discord.api);
  }

  @OptionsFor('discord.emoji_added', 'channel')
  emojiAdded() {
    return listChannels(this.discord.api);
  }

  @OptionsFor('discord.send_message', 'channel')
  sendMessage() {
    return listChannels(this.discord.api);
  }

  @OptionsFor('discord.reply_to_message', 'channel')
  replyToMessage() {
    return listChannels(this.discord.api);
  }

  @OptionsFor('discord.send_gif', 'channel')
  sendGif() {
    return listChannels(this.discord.api);
  }

  @OptionsFor('discord.send_rich_message', 'channel')
  sendRichMessage() {
    return listChannels(this.discord.api);
  }

  @OptionsFor('discord.pin_message', 'channel')
  pinMessage() {
    return listChannels(this.discord.api);
  }

  @OptionsFor('discord.member_joined', 'server')
  memberJoined() {
    return listServers(this.discord.api);
  }
}
