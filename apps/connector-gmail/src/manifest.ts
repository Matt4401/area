import type { ConnectorManifest } from '@area/contracts';

/** Gmail's envelope, drawn for AREA: red flap, blue and green sides. */
const icon =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
  '<path fill="#4285F4" d="M2 6.5V18a1.5 1.5 0 0 0 1.5 1.5H6V10.2L2 7.3z"/>' +
  '<path fill="#34A853" d="M18 19.5h2.5A1.5 1.5 0 0 0 22 18V6.5l-4 2.8z"/>' +
  '<path fill="#EA4335" d="M6 10.2V5.7l6 4.5 6-4.5v4.5l-6 4.5z"/>' +
  '<path fill="#FBBC04" d="M18 5.7v4.5l4-3V5.9c0-1.6-1.8-2.5-3.1-1.6z"/>' +
  '<path fill="#C5221F" d="M2 5.9v1.4l4 2.9V5.7l-.9-.7A1.9 1.9 0 0 0 2 5.9z"/>' +
  '</svg>';

/**
 * What this connector offers, published to core at every startup and served
 * to the clients in about.json. Validated at boot: an invalid manifest stops
 * the startup. Fields and parameter types:
 * apps/docs/src/reference/about-json.md.
 */
export const manifest = {
  schemaVersion: 1,
  name: 'gmail',
  version: '0.1.0',
  displayName: { en: 'Gmail', fr: 'Gmail' },
  description: {
    en: 'React to the emails you receive, and send or answer emails from your Gmail account.',
    fr: 'Réagissez aux e-mails que vous recevez, et envoyez ou répondez depuis votre compte Gmail.',
  },
  color: '#EA4335',
  icon,
  // The user's Google account, through core's OAuth2 flow (ADR-0023); core needs
  // OAUTH_GMAIL_CLIENT_ID and _SECRET. The two narrowest scopes covering the
  // REActions: read the mailbox, send as the user.
  auth: {
    type: 'oauth2',
    scopes: [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.send',
    ],
    authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    revocationUrl: 'https://oauth2.googleapis.com/revoke',
    // Google returns a refresh token only with offline access, and only on first
    // consent unless asked again: without both, the connection dies after an hour.
    authorizationParams: { access_type: 'offline', prompt: 'consent' },
  },
  actions: [
    {
      id: 'gmail.email_received',
      pollIntervalSeconds: 60,
      label: { en: 'Email received', fr: 'E-mail reçu' },
      description: {
        en: 'A new email arrives in your mailbox, optionally in one label.',
        fr: 'Un nouvel e-mail arrive dans votre boîte, éventuellement sous un libellé.',
      },
      params: [
        {
          // The user's labels, read from their mailbox (#170, #275). Not set means INBOX: a
          // dynamic select declares no default, the Action applies it.
          key: 'label',
          type: 'select',
          source: 'dynamic',
          required: false,
          label: { en: 'Label', fr: 'Libellé' },
          description: {
            en: 'Only emails with this label start the workflow. Inbox when left empty.',
            fr: 'Seuls les e-mails portant ce libellé lancent le workflow. Boîte de réception si vide.',
          },
        },
      ],
      outputs: [
        { key: 'subject', type: 'string', label: { en: 'Subject', fr: 'Objet' } },
        { key: 'from', type: 'string', label: { en: 'From', fr: 'De' } },
        { key: 'to', type: 'string', label: { en: 'To', fr: 'À' } },
        { key: 'snippet', type: 'string', label: { en: 'Preview', fr: 'Aperçu' } },
        {
          key: 'bodyText',
          type: 'string',
          label: { en: 'Body (plain text, first 8 KB)', fr: 'Corps (texte brut, 8 Ko max)' },
        },
        { key: 'messageId', type: 'string', label: { en: 'Message id', fr: 'Id du message' } },
        { key: 'threadId', type: 'string', label: { en: 'Thread id', fr: 'Id du fil' } },
        { key: 'url', type: 'string', label: { en: 'Link', fr: 'Lien' } },
        { key: 'receivedAt', type: 'datetime', label: { en: 'Received at', fr: 'Reçu le' } },
        {
          key: 'hasAttachments',
          type: 'boolean',
          label: { en: 'Has attachments', fr: 'Contient des pièces jointes' },
        },
      ],
    },
  ],
  reactions: [],
} satisfies ConnectorManifest;
