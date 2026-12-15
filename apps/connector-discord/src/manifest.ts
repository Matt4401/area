import type { ConnectorManifest } from '@area/contracts';

/**
 * What this connector offers, published to core at every startup and served
 * to the clients in about.json. Validated at boot: an invalid manifest stops
 * the startup. Fields and parameter types:
 * apps/docs/src/reference/about-json.md.
 *
 * One AREA bot acts for every user (ADR-0006, ADR-0023): nobody connects a
 * Discord account, so `auth` is `none` and the bot token is the connector's own
 * configuration (`DISCORD_BOT_TOKEN`).
 */

export const manifest = {
  schemaVersion: 1,
  name: 'discord',
  version: '0.1.0',
  displayName: { en: 'Discord' },
  description: {
    en: 'React to messages in a channel, and post in channels or send direct messages with the AREA bot.',
    fr: 'Réagissez aux messages d’un salon, et publiez dans des salons ou envoyez des messages privés avec le bot AREA.',
  },
  color: '#5865f2',
  auth: { type: 'none' },
  actions: [],
  reactions: [],
} satisfies ConnectorManifest;
