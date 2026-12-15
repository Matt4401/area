import { Injectable } from '@nestjs/common';
import { ConfigService } from '@area/config';
import { DiscordApi } from './api.ts';

/** The Discord API client, authenticated as the AREA bot from `DISCORD_BOT_TOKEN`. */
export const discordApiProvider = {
  provide: DiscordApi,
  inject: [ConfigService],
  useFactory: (config: ConfigService) =>
    new DiscordApi(
      config.getOrThrow<string>('DISCORD_BOT_TOKEN'),
      config.getOrThrow<string>('DISCORD_API_URL'),
    ),
};

/** The AREA bot: its API client and who it is on Discord. */
@Injectable()
export class DiscordService {
  private botId: Promise<string> | undefined;

  constructor(readonly api: DiscordApi) {}

  /** The bot's own user id, asked once; a failed ask is asked again next time. */
  botUserId(): Promise<string> {
    this.botId ??= this.api.request<{ id: string }>('GET', '/users/@me').then(
      (me) => me.id,
      (err: unknown) => {
        this.botId = undefined;
        throw err;
      },
    );
    return this.botId;
  }
}
