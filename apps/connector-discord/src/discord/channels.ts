import { MAX_PARAM_OPTIONS, type ParamOption } from '@area/contracts';
import type { DiscordApi } from './api.ts';

/** A Discord server (a "guild" in its API). */
export interface Server {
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

/** Servers Discord lists per page. */
const PAGE_SIZE = 200;

/**
 * Every server the bot is in, by name: the servers of all AREA users together. Never show it to a
 * user, `DiscordAccess.servers` keeps the ones they manage.
 */
export async function botServers(api: DiscordApi): Promise<Server[]> {
  const servers: Server[] = [];
  for (let after = '0'; ; after = servers.at(-1)!.id) {
    const page = await api.request<Server[]>('GET', '/users/@me/guilds', {
      query: { limit: PAGE_SIZE, after },
    });
    servers.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return servers.sort((a, b) => a.name.localeCompare(b.name));
}

/** Servers as the choices of the server picker. */
export const serverOptions = (servers: readonly Server[]): ParamOption[] =>
  servers
    .slice(0, MAX_PARAM_OPTIONS)
    .map((server) => ({ value: server.id, label: server.name.slice(0, MAX_LABEL) }));

/** The text channels of `servers` (#281), as `#channel (server)`. */
export async function listChannels(
  api: DiscordApi,
  servers: readonly Server[],
): Promise<ParamOption[]> {
  const options: ParamOption[] = [];
  for (const server of servers) {
    if (options.length >= MAX_PARAM_OPTIONS) break;
    const channels = await api.request<Channel[]>('GET', `/guilds/${server.id}/channels`);
    for (const channel of channels
      .filter((c) => TEXT_CHANNEL_TYPES.has(c.type))
      .sort((a, b) => a.position - b.position)) {
      options.push({
        value: channel.id,
        label: `#${channel.name} (${server.name})`.slice(0, MAX_LABEL),
      });
    }
  }
  return options.slice(0, MAX_PARAM_OPTIONS);
}
