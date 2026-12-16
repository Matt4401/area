import type { ConnectorManifest } from '@area/contracts';

/**
 * GitHub's mark, from Simple Icons (CC0). The mark is a disc with the cat cut
 * out: the white circle behind it keeps the cat visible on a dark theme.
 */
const icon =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
  '<circle cx="12" cy="12.297" r="11.9" fill="#FFFFFF"/>' +
  '<path fill="#24292F" d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/>' +
  '</svg>';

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
  icon,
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
