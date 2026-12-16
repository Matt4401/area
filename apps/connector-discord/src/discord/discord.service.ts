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
  private readonly botRoles = new Map<string, Promise<string | null>>();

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

  /**
   * The role Discord created for the bot in a server, or null without one. It has the bot's name,
   * so members easily pick it instead of the bot when they type `@`. Asked once per server.
   */
  botRoleId(guildId: string): Promise<string | null> {
    let role = this.botRoles.get(guildId);
    if (!role) {
      role = this.findBotRole(guildId).catch((err: unknown) => {
        this.botRoles.delete(guildId);
        throw err;
      });
      this.botRoles.set(guildId, role);
    }
    return role;
  }

  private async findBotRole(guildId: string): Promise<string | null> {
    const botId = await this.botUserId();
    const roles = await this.api.request<{ id: string; tags?: { bot_id?: string } }[]>(
      'GET',
      `/guilds/${guildId}/roles`,
    );
    return roles.find((role) => role.tags?.bot_id === botId)?.id ?? null;
  }
}
