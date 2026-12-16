import type { ConnectorManifest } from '@area/contracts';
import { MAX_CONTENT } from './discord/params.ts';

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

/** The channel picker: the text channels of the servers the bot is in (#281). */
const channel = {
  key: 'channel',
  type: 'select',
  source: 'dynamic',
  label: { en: 'Channel', fr: 'Salon' },
} as const;

const content = {
  key: 'content',
  type: 'text',
  maxLength: MAX_CONTENT,
  label: { en: 'Message', fr: 'Message' },
  description: {
    en: 'Mentions such as @everyone are shown as text and notify nobody.',
    fr: 'Les mentions comme @everyone restent du texte et ne notifient personne.',
  },
} as const;

const messageId = {
  key: 'messageId',
  type: 'string',
  label: { en: 'Message id', fr: 'Id du message' },
} as const;
const channelId = {
  key: 'channelId',
  type: 'string',
  label: { en: 'Channel id', fr: 'Id du salon' },
} as const;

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
  reactions: [
    {
      id: 'discord.send_message',
      label: { en: 'Send a message', fr: 'Envoyer un message' },
      description: {
        en: 'The AREA bot posts a message in a channel.',
        fr: 'Le bot AREA publie un message dans un salon.',
      },
      params: [channel, content],
      outputs: [
        messageId,
        channelId,
        { key: 'url', type: 'string', label: { en: 'Link', fr: 'Lien' } },
      ],
    },
    {
      id: 'discord.send_dm',
      label: { en: 'Send a direct message', fr: 'Envoyer un message privé' },
      description: {
        en: 'The AREA bot sends a direct message to a member of a server it is in.',
        fr: 'Le bot AREA envoie un message privé à un membre d’un serveur où il se trouve.',
      },
      params: [
        {
          key: 'user',
          type: 'string',
          maxLength: 20,
          pattern: '^\\d{17,20}$',
          label: { en: 'Member’s Discord id', fr: 'Id Discord du membre' },
          description: {
            en: 'In Discord, turn on Developer Mode, then right-click the member and Copy User ID.',
            fr: 'Dans Discord, activez le mode développeur, puis clic droit sur le membre et Copier l’identifiant.',
          },
          placeholder: { en: '123456789012345678', fr: '123456789012345678' },
        },
        content,
      ],
      outputs: [messageId, channelId],
    },
  ],
} satisfies ConnectorManifest;
