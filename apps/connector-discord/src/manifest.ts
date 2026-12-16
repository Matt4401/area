import type { ConnectorManifest } from '@area/contracts';
import { MAX_CARD_TEXT, MAX_CARD_TITLE, MAX_CONTENT } from './discord/params.ts';

/** Discord's mark in its brand color, from Simple Icons (CC0). */
const icon =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
  '<path fill="#5865F2" d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"/>' +
  '</svg>';

/**
 * What this connector offers, published to core at every startup and served
 * to the clients in about.json. Validated at boot: an invalid manifest stops
 * the startup. Fields and parameter types:
 * apps/docs/src/reference/about-json.md.
 *
 * One AREA bot acts for every user (ADR-0006), with the connector's own token
 * (`DISCORD_BOT_TOKEN`). Users connect their Discord account so the connector
 * knows which servers they manage: a node reaches no other (`DiscordAccess`).
 */

/** The channel picker: the text channels of the servers the user manages and the bot is in (#281). */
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
const url = { key: 'url', type: 'string', label: { en: 'Link', fr: 'Lien' } } as const;

/** What every Action about a message publishes. */
const messageOutputs = [
  { key: 'content', type: 'string', label: { en: 'Message', fr: 'Message' } },
  { key: 'author', type: 'string', label: { en: 'Author', fr: 'Auteur' } },
  { key: 'authorId', type: 'string', label: { en: 'Author id', fr: 'Id de l’auteur' } },
  messageId,
  url,
  { key: 'postedAt', type: 'datetime', label: { en: 'Posted at', fr: 'Publié le' } },
] as const;

/** An existing message: the channel it is in, and its id. */
const targetMessage = [
  {
    ...channel,
    description: {
      en: 'The channel the message is in.',
      fr: 'Le salon où se trouve le message.',
    },
  },
  {
    key: 'messageId',
    type: 'string',
    label: { en: 'Message id', fr: 'Id du message' },
    description: {
      en: 'Use the message id of an earlier step.',
      fr: 'Utilisez l’id du message d’une étape précédente.',
    },
    placeholder: { en: '{{ trigger.messageId }}', fr: '{{ trigger.messageId }}' },
  },
] as const;

export const manifest = {
  schemaVersion: 1,
  name: 'discord',
  version: '0.2.0',
  displayName: { en: 'Discord' },
  description: {
    en: 'React to messages, mentions, emojis and new members, and post messages, cards and GIFs with the AREA bot.',
    fr: 'Réagissez aux messages, mentions, emojis et nouveaux membres, et publiez messages, cartes et GIF avec le bot AREA.',
  },
  color: '#5865f2',
  icon,
  // The user's Discord account, through core's OAuth2 flow (ADR-0023); core needs
  // OAUTH_DISCORD_CLIENT_ID and _SECRET. `guilds` reads their servers and permissions. `bot`
  // makes the consent page add the AREA bot to the server they pick, with `permissions`:
  // View Channels, Send Messages, Read Message History, Embed Links, Pin Messages.
  auth: {
    type: 'oauth2',
    scopes: ['identify', 'guilds', 'bot'],
    authorizationUrl: 'https://discord.com/oauth2/authorize',
    tokenUrl: 'https://discord.com/api/oauth2/token',
    revocationUrl: 'https://discord.com/api/oauth2/token/revoke',
    authorizationParams: { permissions: '2251799813770240' },
  },
  actions: [
    {
      id: 'discord.message_posted',
      // A chat message should start its workflow soon: the shortest interval allowed (ADR-0025).
      // One poll costs one or two Discord calls per trigger, far below the bot's limits.
      pollIntervalSeconds: 30,
      label: { en: 'Message posted', fr: 'Message publié' },
      description: {
        en: 'A message is posted in a channel, optionally only when it starts with a prefix such as !bug. The bot’s own messages are ignored.',
        fr: 'Un message est publié dans un salon, éventuellement seulement s’il commence par un préfixe comme !bug. Les messages du bot sont ignorés.',
      },
      params: [
        channel,
        {
          key: 'prefix',
          type: 'string',
          required: false,
          maxLength: 100,
          label: { en: 'Starts with', fr: 'Commence par' },
          placeholder: { en: '!bug', fr: '!bug' },
        },
      ],
      outputs: [...messageOutputs],
    },
    {
      id: 'discord.bot_mentioned',
      pollIntervalSeconds: 30,
      label: { en: 'Bot mentioned', fr: 'Bot mentionné' },
      description: {
        en: 'Someone mentions the AREA bot in a channel. The message comes without the mention.',
        fr: 'Quelqu’un mentionne le bot AREA dans un salon. Le message arrive sans la mention.',
      },
      params: [channel],
      outputs: [...messageOutputs],
    },
    {
      id: 'discord.emoji_added',
      pollIntervalSeconds: 30,
      label: { en: 'Emoji added to a message', fr: 'Emoji ajouté à un message' },
      description: {
        en: 'Someone adds a given emoji to one of the 100 latest messages of a channel. Starts once per message.',
        fr: 'Quelqu’un ajoute un emoji donné à l’un des 100 derniers messages d’un salon. Se déclenche une fois par message.',
      },
      params: [
        channel,
        {
          key: 'emoji',
          type: 'string',
          maxLength: 64,
          label: { en: 'Emoji', fr: 'Emoji' },
          description: {
            en: 'Paste the emoji itself, or :name: for an emoji of your server.',
            fr: 'Collez l’emoji lui-même, ou :nom: pour un emoji de votre serveur.',
          },
          placeholder: { en: '✅', fr: '✅' },
        },
      ],
      outputs: [
        { key: 'emoji', type: 'string', label: { en: 'Emoji', fr: 'Emoji' } },
        { key: 'count', type: 'number', label: { en: 'Times added', fr: 'Nombre d’ajouts' } },
        ...messageOutputs,
      ],
    },
    {
      id: 'discord.member_joined',
      pollIntervalSeconds: 30,
      label: { en: 'Member joined', fr: 'Nouveau membre' },
      description: {
        en: 'Someone joins a server. The server must post Discord’s welcome messages in a channel the bot can see.',
        fr: 'Quelqu’un rejoint un serveur. Le serveur doit publier les messages de bienvenue de Discord dans un salon que le bot voit.',
      },
      params: [
        {
          key: 'server',
          type: 'select',
          source: 'dynamic',
          label: { en: 'Server', fr: 'Serveur' },
        },
      ],
      outputs: [
        { key: 'member', type: 'string', label: { en: 'Member', fr: 'Membre' } },
        { key: 'memberId', type: 'string', label: { en: 'Member id', fr: 'Id du membre' } },
        { key: 'server', type: 'string', label: { en: 'Server', fr: 'Serveur' } },
        { key: 'joinedAt', type: 'datetime', label: { en: 'Joined at', fr: 'Arrivé le' } },
      ],
    },
  ],
  reactions: [
    {
      id: 'discord.send_message',
      label: { en: 'Send a message', fr: 'Envoyer un message' },
      description: {
        en: 'The AREA bot posts a message in a channel.',
        fr: 'Le bot AREA publie un message dans un salon.',
      },
      params: [channel, content],
      outputs: [messageId, channelId, url],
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
    {
      id: 'discord.reply_to_message',
      label: { en: 'Reply to a message', fr: 'Répondre à un message' },
      description: {
        en: 'The AREA bot replies to a message of a channel, for example the one that started the workflow.',
        fr: 'Le bot AREA répond à un message d’un salon, par exemple celui qui a lancé le workflow.',
      },
      params: [...targetMessage, content],
      outputs: [messageId, channelId, url],
    },
    {
      id: 'discord.send_gif',
      label: { en: 'Send a GIF', fr: 'Envoyer un GIF' },
      description: {
        en: 'The AREA bot posts a GIF in a channel, found by keyword or from a link.',
        fr: 'Le bot AREA publie un GIF dans un salon, trouvé par mot-clé ou depuis un lien.',
      },
      params: [
        channel,
        {
          key: 'gif',
          type: 'string',
          maxLength: MAX_CONTENT,
          label: { en: 'Keyword or GIF link', fr: 'Mot-clé ou lien du GIF' },
          description: {
            en: 'A keyword posts a matching GIF. A link starting with https:// posts that GIF.',
            fr: 'Un mot-clé publie un GIF correspondant. Un lien commençant par https:// publie ce GIF.',
          },
          placeholder: { en: 'party', fr: 'party' },
        },
        {
          ...content,
          required: false,
          label: { en: 'Text with the GIF', fr: 'Texte avec le GIF' },
        },
      ],
      outputs: [
        messageId,
        channelId,
        url,
        { key: 'gifUrl', type: 'string', label: { en: 'GIF link', fr: 'Lien du GIF' } },
      ],
    },
    {
      id: 'discord.send_rich_message',
      label: { en: 'Send a rich message', fr: 'Envoyer un message enrichi' },
      description: {
        en: 'The AREA bot posts a card in a channel, with a title, a text, a color, a link and an image.',
        fr: 'Le bot AREA publie une carte dans un salon, avec un titre, un texte, une couleur, un lien et une image.',
      },
      params: [
        channel,
        {
          key: 'title',
          type: 'string',
          maxLength: MAX_CARD_TITLE,
          label: { en: 'Title', fr: 'Titre' },
        },
        {
          key: 'content',
          type: 'text',
          required: false,
          maxLength: MAX_CARD_TEXT,
          label: { en: 'Text', fr: 'Texte' },
        },
        {
          key: 'color',
          type: 'select',
          required: false,
          label: { en: 'Color', fr: 'Couleur' },
          options: [
            { value: 'blue', label: { en: 'Blue', fr: 'Bleu' } },
            { value: 'green', label: { en: 'Green', fr: 'Vert' } },
            { value: 'yellow', label: { en: 'Yellow', fr: 'Jaune' } },
            { value: 'red', label: { en: 'Red', fr: 'Rouge' } },
            { value: 'gray', label: { en: 'Gray', fr: 'Gris' } },
          ],
        },
        {
          key: 'link',
          type: 'string',
          required: false,
          maxLength: 2048,
          label: { en: 'Link of the title', fr: 'Lien du titre' },
          placeholder: { en: 'https://example.com', fr: 'https://example.com' },
        },
        {
          key: 'image',
          type: 'string',
          required: false,
          maxLength: 2048,
          label: { en: 'Image link', fr: 'Lien de l’image' },
          placeholder: { en: 'https://example.com/image.png', fr: 'https://example.com/image.png' },
        },
      ],
      outputs: [messageId, channelId, url],
    },
    {
      id: 'discord.pin_message',
      label: { en: 'Pin a message', fr: 'Épingler un message' },
      description: {
        en: 'The AREA bot pins a message of a channel, for example the one that started the workflow.',
        fr: 'Le bot AREA épingle un message d’un salon, par exemple celui qui a lancé le workflow.',
      },
      params: [...targetMessage],
      outputs: [messageId, channelId],
    },
  ],
} satisfies ConnectorManifest;
