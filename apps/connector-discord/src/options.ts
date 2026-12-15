import { Injectable } from '@nestjs/common';
import { OptionsFor } from '@area/connector-kit';
import { listChannels } from './discord/channels.ts';
import { DiscordService } from './discord/discord.service.ts';

/** The channel picker of every node that takes a channel (#281). */
@Injectable()
export class ChannelOptions {
  constructor(private readonly discord: DiscordService) {}

  @OptionsFor('discord.send_message', 'channel')
  sendMessage() {
    return listChannels(this.discord.api);
  }
}
