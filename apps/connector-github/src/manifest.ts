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

/** Like `issueNumber`: text, so it can come from `{{ trigger.number }}`. */
const pullNumber = {
  ...issueNumber,
  key: 'pullNumber',
  label: { en: 'Pull request number', fr: 'Numéro de la pull request' },
} as const;

export const manifest = {
  schemaVersion: 1,
  name: 'github',
  version: '0.1.0',
  displayName: { en: 'GitHub' },
  description: {
    en: 'React to new issues, pull requests, failed runs and releases; open, label, assign, comment on and close issues, and request reviews.',
    fr: 'Réagissez aux nouvelles issues, pull requests, exécutions en échec et versions ; ouvrez, étiquetez, assignez, commentez et fermez des issues, et demandez des relectures.',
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
    {
      id: 'github.pull_request_opened',
      pollIntervalSeconds: 60,
      label: { en: 'Pull request opened', fr: 'Pull request ouverte' },
      description: {
        en: 'A new pull request is opened on a repository.',
        fr: 'Une nouvelle pull request est ouverte sur un dépôt.',
      },
      params: [repository],
      outputs: [
        { key: 'title', type: 'string', label: { en: 'Title', fr: 'Titre' } },
        { key: 'body', type: 'string', label: { en: 'Description', fr: 'Description' } },
        { key: 'url', type: 'string', label: { en: 'Link', fr: 'Lien' } },
        { key: 'number', type: 'number', label: { en: 'Number', fr: 'Numéro' } },
        { key: 'author', type: 'string', label: { en: 'Author', fr: 'Auteur' } },
        { key: 'branch', type: 'string', label: { en: 'Branch', fr: 'Branche' } },
        { key: 'baseBranch', type: 'string', label: { en: 'Target branch', fr: 'Branche cible' } },
        { key: 'draft', type: 'boolean', label: { en: 'Draft', fr: 'Brouillon' } },
        { key: 'createdAt', type: 'datetime', label: { en: 'Opened at', fr: 'Ouverte le' } },
      ],
    },
    {
      id: 'github.workflow_run_failed',
      pollIntervalSeconds: 60,
      label: { en: 'Workflow run failed', fr: "Échec d'un workflow" },
      description: {
        en: 'A GitHub Actions run ends in failure, on any branch or on one.',
        fr: 'Une exécution GitHub Actions échoue, sur toutes les branches ou sur une seule.',
      },
      params: [
        repository,
        {
          key: 'branch',
          type: 'string',
          required: false,
          maxLength: 255,
          label: { en: 'Branch (all when empty)', fr: 'Branche (toutes si vide)' },
          placeholder: { en: 'e.g. main', fr: 'par ex. main' },
        },
      ],
      outputs: [
        { key: 'workflow', type: 'string', label: { en: 'Workflow', fr: 'Workflow' } },
        { key: 'branch', type: 'string', label: { en: 'Branch', fr: 'Branche' } },
        { key: 'commit', type: 'string', label: { en: 'Commit', fr: 'Commit' } },
        { key: 'author', type: 'string', label: { en: 'Triggered by', fr: 'Déclenché par' } },
        { key: 'url', type: 'string', label: { en: 'Link', fr: 'Lien' } },
        { key: 'runNumber', type: 'number', label: { en: 'Run number', fr: "Numéro d'exécution" } },
        { key: 'failedAt', type: 'datetime', label: { en: 'Failed at', fr: 'Échouée le' } },
      ],
    },
    {
      id: 'github.release_published',
      pollIntervalSeconds: 60,
      label: { en: 'Release published', fr: 'Version publiée' },
      description: {
        en: 'A release is published on a repository (drafts are not).',
        fr: 'Une version est publiée sur un dépôt (pas les brouillons).',
      },
      params: [repository],
      outputs: [
        { key: 'tag', type: 'string', label: { en: 'Tag', fr: 'Tag' } },
        { key: 'name', type: 'string', label: { en: 'Name', fr: 'Nom' } },
        { key: 'notes', type: 'string', label: { en: 'Release notes', fr: 'Notes de version' } },
        { key: 'url', type: 'string', label: { en: 'Link', fr: 'Lien' } },
        { key: 'prerelease', type: 'boolean', label: { en: 'Pre-release', fr: 'Pré-version' } },
        { key: 'author', type: 'string', label: { en: 'Author', fr: 'Auteur' } },
        { key: 'publishedAt', type: 'datetime', label: { en: 'Published at', fr: 'Publiée le' } },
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
    {
      id: 'github.create_issue',
      label: { en: 'Create an issue', fr: 'Créer une issue' },
      description: {
        en: 'Opens an issue on a repository, for example from an email or a chat message.',
        fr: 'Ouvre une issue sur un dépôt, par exemple depuis un mail ou un message.',
      },
      params: [
        repository,
        { key: 'title', type: 'string', maxLength: 256, label: { en: 'Title', fr: 'Titre' } },
        {
          key: 'body',
          type: 'text',
          required: false,
          maxLength: 65_536,
          label: { en: 'Description', fr: 'Description' },
        },
        {
          key: 'labels',
          type: 'string',
          required: false,
          maxLength: 600,
          label: { en: 'Labels (comma separated)', fr: 'Labels (séparés par des virgules)' },
          placeholder: { en: 'e.g. bug, support', fr: 'par ex. bug, support' },
        },
      ],
      outputs: [
        { key: 'number', type: 'number', label: { en: 'Issue number', fr: "Numéro de l'issue" } },
        { key: 'url', type: 'string', label: { en: 'Issue link', fr: "Lien de l'issue" } },
      ],
    },
    {
      id: 'github.close_issue',
      label: { en: 'Close an issue', fr: 'Fermer une issue' },
      description: {
        en: 'Closes an issue or a pull request, with an optional comment.',
        fr: 'Ferme une issue ou une pull request, avec un commentaire facultatif.',
      },
      params: [
        repository,
        issueNumber,
        {
          key: 'reason',
          type: 'select',
          required: false,
          label: { en: 'Reason', fr: 'Raison' },
          options: [
            { value: 'completed', label: { en: 'Completed', fr: 'Terminée' } },
            { value: 'not_planned', label: { en: 'Not planned', fr: 'Non prévue' } },
          ],
        },
        {
          key: 'comment',
          type: 'text',
          required: false,
          maxLength: 65_536,
          label: { en: 'Comment', fr: 'Commentaire' },
        },
      ],
      outputs: [
        { key: 'state', type: 'string', label: { en: 'State', fr: 'État' } },
        { key: 'url', type: 'string', label: { en: 'Link', fr: 'Lien' } },
      ],
    },
    {
      id: 'github.request_review',
      label: { en: 'Request a review', fr: 'Demander une relecture' },
      description: {
        en: 'Asks a member to review a pull request.',
        fr: 'Demande à un membre de relire une pull request.',
      },
      params: [
        repository,
        pullNumber,
        {
          key: 'reviewer',
          type: 'string',
          maxLength: 39,
          label: { en: 'Reviewer (GitHub username)', fr: "Relecteur (nom d'utilisateur GitHub)" },
        },
      ],
      outputs: [
        {
          key: 'reviewers',
          type: 'string',
          label: {
            en: 'Requested reviewers (comma separated)',
            fr: 'Relecteurs demandés (séparés par des virgules)',
          },
        },
        {
          key: 'url',
          type: 'string',
          label: { en: 'Pull request link', fr: 'Lien de la pull request' },
        },
      ],
    },
  ],
} satisfies ConnectorManifest;
