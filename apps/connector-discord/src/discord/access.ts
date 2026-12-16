import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { type GuardedNode, NodeGuard, ReactionError, TokenClient } from '@area/connector-kit';
import type { KeyValues } from '@area/contracts';
import { MessageFailure } from '@area/messaging';
import { asPoll } from '../actions/messages.ts';
import { type DiscordApi, DiscordError } from './api.ts';
import { botServers, type Server } from './channels.ts';
import { DiscordService } from './discord.service.ts';
import { snowflakeOf } from './params.ts';

interface UserServer {
  id: string;
  owner?: boolean;
  /** The user's permissions in the server, a bit field too large for a number. */
  permissions?: string;
}

/** Permission bits that let someone manage a server: Administrator, Manage Server. */
const CAN_MANAGE = (1n << 3n) | (1n << 5n);
/** How long a user's servers are kept: losing Manage Server takes effect within this time. */
const CACHE_MS = 60_000;
/** The parameters that name what a node reads or writes. Every node of the manifest has one. */
export const TARGET_PARAMS = ['channel', 'server', 'user'] as const;

const canManage = ({ owner, permissions }: UserServer): boolean =>
  owner === true || (/^\d+$/.test(permissions ?? '') && (BigInt(permissions!) & CAN_MANAGE) !== 0n);

const denied = () =>
  new DiscordError(
    'server_not_allowed',
    'this is not in a Discord server the connected account manages',
    false,
  );

/**
 * Who may use the AREA bot where (ADR-0006). One bot sits in the servers of many users and sees
 * them all, so the bot's own access proves nothing: a user reaches a server only when the Discord
 * account they connected can manage it. Parameters can name any id, so this is checked at every
 * poll and every REAction, not only in the pickers.
 */
@Injectable()
export class DiscordAccess {
  private readonly managed = new Map<string, { until: number; servers: Promise<Set<string>> }>();
  private readonly api: DiscordApi;

  constructor(
    discord: DiscordService,
    private readonly tokens: TokenClient,
  ) {
    this.api = discord.api;
  }

  /** The servers the user manages and the bot is in: the only ones the pickers offer. */
  async servers(token: string): Promise<Server[]> {
    const managed = await this.managedBy(token);
    return (await botServers(this.api)).filter((server) => managed.has(server.id));
  }

  /**
   * Refuses parameters that reach outside the user's servers. Fails closed: a node that names
   * no channel, server or member is refused too.
   */
  async check(token: string, params: KeyValues): Promise<void> {
    const targets = TARGET_PARAMS.filter((key) => Object.hasOwn(params, key));
    if (targets.length === 0) {
      throw new DiscordError('invalid_parameter', 'a channel, server or user is required', false);
    }
    for (const key of targets) {
      const id = snowflakeOf(params, key);
      const allowed =
        key === 'channel'
          ? await this.ownsChannel(token, id)
          : key === 'server'
            ? (await this.managedBy(token)).has(id)
            : await this.hasMember(token, id);
      if (!allowed) throw denied();
    }
  }

  /** `check` for a REAction job, with the user's token asked from `credentials`. */
  async checkJob(userId: string, params: KeyValues): Promise<void> {
    let token: string;
    try {
      token = await this.tokens.forUser(userId);
    } catch (err) {
      if (err instanceof MessageFailure) {
        throw new ReactionError(err.code, err.message, err.retryable);
      }
      throw err;
    }
    try {
      await this.check(token, params);
    } catch (err) {
      if (err instanceof DiscordError && err.code === 'token_revoked') {
        await this.tokens.reportRejected(userId);
      }
      throw err;
    }
  }

  /** The check in front of every Action and REAction of this connector, run by the kit. */
  @NodeGuard()
  async guard({ kind, userId, params, accessToken }: GuardedNode): Promise<void> {
    if (kind === 'reaction') return this.checkJob(userId, params);
    await asPoll(async () => {
      if (!accessToken) {
        throw new DiscordError('token_not_connected', 'Discord is not connected', false);
      }
      await this.check(accessToken, params);
    });
  }

  private async ownsChannel(token: string, channelId: string): Promise<boolean> {
    const managed = await this.managedBy(token);
    // A direct message channel has no server: nobody reaches the bot's private conversations.
    const { guild_id: server } = await this.api.request<{ guild_id?: string }>(
      'GET',
      `/channels/${channelId}`,
    );
    return server !== undefined && managed.has(server);
  }

  private async hasMember(token: string, userId: string): Promise<boolean> {
    for (const server of await this.servers(token)) {
      try {
        await this.api.request('GET', `/guilds/${server.id}/members/${userId}`);
        return true;
      } catch (err) {
        if (!(err instanceof DiscordError && err.code === 'unknown_target')) throw err;
      }
    }
    return false;
  }

  /** Ids of the servers the token's account manages. Keyed by a hash: the token is never kept. */
  private managedBy(token: string): Promise<Set<string>> {
    const key = createHash('sha256').update(token).digest('base64');
    const now = Date.now();
    const known = this.managed.get(key);
    if (known && known.until > now) return known.servers;
    for (const [old, { until }] of this.managed) if (until <= now) this.managed.delete(old);

    const servers = this.api
      .request<UserServer[]>('GET', '/users/@me/guilds', {
        query: { limit: 200 },
        userToken: token,
      })
      .then((found) => new Set(found.filter(canManage).map((server) => server.id)));
    this.managed.set(key, { until: now + CACHE_MS, servers });
    servers.catch(() => this.managed.delete(key));
    return servers;
  }
}
