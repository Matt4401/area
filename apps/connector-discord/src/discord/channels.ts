import { MAX_PARAM_OPTIONS, type ParamOption } from '@area/contracts';
import type { DiscordApi } from './api.ts';

interface Guild {
  id: string;
  name: string;
}
interface Channel {
  id: string;
  name: string;
  type: number;
  position: number;
}

/** Text (0) and announcement (5) channels: the ones a bot reads and posts in. */
const TEXT_CHANNEL_TYPES = new Set([0, 5]);
/** Longest label `ParamOption` accepts. */
const MAX_LABEL = 200;

/**
 * The text channels of every server the bot is in (#281), as `#channel (server)`. The service
 * has no per-user account (`auth: none`), so every user sees the same list: the bot is only
 * invited to the team's server (see the README).
 */
export async function listChannels(api: DiscordApi): Promise<ParamOption[]> {
  const guilds = await api.request<Guild[]>('GET', '/users/@me/guilds', {
    query: { limit: 200 },
  });
  const options: ParamOption[] = [];
  for (const guild of [...guilds].sort((a, b) => a.name.localeCompare(b.name))) {
    if (options.length >= MAX_PARAM_OPTIONS) break;
    const channels = await api.request<Channel[]>('GET', `/guilds/${guild.id}/channels`);
    for (const channel of channels
      .filter((c) => TEXT_CHANNEL_TYPES.has(c.type))
      .sort((a, b) => a.position - b.position)) {
      options.push({
        value: channel.id,
        label: `#${channel.name} (${guild.name})`.slice(0, MAX_LABEL),
      });
    }
  }
  return options.slice(0, MAX_PARAM_OPTIONS);
}
