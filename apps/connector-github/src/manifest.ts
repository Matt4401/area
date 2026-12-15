import type { ConnectorManifest } from '@area/contracts';

/**
 * What this connector offers, published to core at every startup and served
 * to the clients in about.json. Validated at boot: an invalid manifest stops
 * the startup. Fields and parameter types:
 * apps/docs/src/reference/about-json.md.
 *
 * GitHub is a GitHub App (ADR-0023): its permissions are set on the app's
 * registration, so `scopes` stays empty. GitHub has no RFC 7009 revocation
 * endpoint, so there is no `revocationUrl`.
 */

/** The repository picker: its options are read from the user's account (issue #170, #266). */
const repository = {
  key: 'repository',
  type: 'select',
  source: 'dynamic',
  label: { en: 'Repository', fr: 'Dépôt' },
} as const;

/**
 * Text, not `number`: the Builder only fills text from an earlier step, and the point is to act
 * on the issue that started the workflow (`{{ trigger.number }}`). Checked when the job runs.
 */
const issueNumber = {
  key: 'issueNumber',
  type: 'string',
  maxLength: 200,
  label: { en: 'Issue or pull request number', fr: "Numéro de l'issue ou de la pull request" },
  placeholder: {
    en: 'e.g. 12, or the number from the trigger',
    fr: 'par ex. 12, ou le numéro venant du déclencheur',
  },
} as const;

export const manifest = {
  schemaVersion: 1,
  name: 'github',
  version: '0.1.0',
  displayName: { en: 'GitHub' },
  description: {
    en: 'React to issues and pull requests, and label, assign or comment on them.',
    fr: 'Réagissez aux issues et pull requests, puis ajoutez des labels, assignez ou commentez.',
  },
  color: '#24292f',
  auth: {
    type: 'oauth2',
    scopes: [],
    authorizationUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
  },
  actions: [
    {
      id: 'github.issue_opened',
      pollIntervalSeconds: 60,
      label: { en: 'Issue opened', fr: 'Issue ouverte' },
      description: {
        en: 'A new issue is opened on a repository.',
        fr: 'Une nouvelle issue est ouverte sur un dépôt.',
      },
      params: [repository],
      outputs: [
        { key: 'title', type: 'string', label: { en: 'Title', fr: 'Titre' } },
        { key: 'body', type: 'string', label: { en: 'Description', fr: 'Description' } },
        { key: 'url', type: 'string', label: { en: 'Link', fr: 'Lien' } },
        { key: 'number', type: 'number', label: { en: 'Number', fr: 'Numéro' } },
        { key: 'author', type: 'string', label: { en: 'Author', fr: 'Auteur' } },
        {
          key: 'labels',
          type: 'string',
          label: { en: 'Labels (comma separated)', fr: 'Labels (séparés par des virgules)' },
        },
        { key: 'createdAt', type: 'datetime', label: { en: 'Opened at', fr: 'Ouverte le' } },
      ],
    },
  ],
  reactions: [
    {
      id: 'github.add_label',
      label: { en: 'Add a label', fr: 'Ajouter un label' },
      description: {
        en: 'Adds a label to an issue or a pull request.',
        fr: 'Ajoute un label à une issue ou à une pull request.',
      },
      params: [
        repository,
        issueNumber,
        {
          key: 'label',
          type: 'string',
          maxLength: 50,
          label: { en: 'Label', fr: 'Label' },
        },
      ],
      outputs: [
        {
          key: 'labels',
          type: 'string',
          label: {
            en: 'All labels (comma separated)',
            fr: 'Tous les labels (séparés par des virgules)',
          },
        },
      ],
    },
    {
      id: 'github.assign',
      label: { en: 'Assign someone', fr: 'Assigner quelqu’un' },
      description: {
        en: 'Assigns an issue or a pull request to a member.',
        fr: 'Assigne une issue ou une pull request à un membre.',
      },
      params: [
        repository,
        issueNumber,
        {
          key: 'assignee',
          type: 'string',
          maxLength: 39,
          label: { en: 'GitHub username', fr: "Nom d'utilisateur GitHub" },
        },
      ],
      outputs: [
        {
          key: 'assignees',
          type: 'string',
          label: { en: 'Assignees (comma separated)', fr: 'Assignés (séparés par des virgules)' },
        },
      ],
    },
    {
      id: 'github.comment',
      label: { en: 'Comment', fr: 'Commenter' },
      description: {
        en: 'Posts a comment on an issue or a pull request.',
        fr: 'Publie un commentaire sur une issue ou une pull request.',
      },
      params: [
        repository,
        issueNumber,
        {
          key: 'body',
          type: 'text',
          maxLength: 65_536,
          label: { en: 'Comment', fr: 'Commentaire' },
        },
      ],
      outputs: [
        { key: 'commentId', type: 'number', label: { en: 'Comment id', fr: 'Id du commentaire' } },
        {
          key: 'commentUrl',
          type: 'string',
          label: { en: 'Comment link', fr: 'Lien du commentaire' },
        },
      ],
    },
  ],
} satisfies ConnectorManifest;
