/**
 * Commit message rules, checked by the `commit-msg` git hook (lefthook) and in CI on every PR.
 * The convention is documented in apps/docs/src/project-management/commits.md.
 *
 * `scopes` is the single source of truth for allowed scopes: the `commit` agent skill reads it too.
 * Add a scope here, in the same commit that first uses it, when no existing one fits.
 */
export const scopes = [
  // Product
  'core', // application server (core service)
  'web', // web client (apps/web)
  'mobile', // Android client
  'github-connector',
  'discord-connector',
  'gmail-connector',
  'workflow', // workflow engine, nodes, key paths
  'auth', // OIDC, OAuth 2.0, sessions
  'api', // OpenAPI contract, about.json
  'db', // schema, migrations
  'config', // packages/config: validated environment per service
  'connectors', // packages/connector-kit, apps/connector-template, scaffold scripts
  'messaging', // broker topology, message contracts, @area/messaging
  'design-system', // packages/design-tokens and packages/ui (ADR-0015)
  // Documentation
  'docs', // documentation site itself (apps/docs: config, theme, scripts)
  'adr',
  'mvp',
  'project-management',
  'readme',
  'claude-md',
  'contributing', // CONTRIBUTING.md
  // Tooling and delivery
  'ai-tooling', // .claude/, agent skills, AGENTS.md
  'workspace', // root package.json, pnpm workspace, shared configs
  'deps',
  'ci',
  'docker',
  'k8s',
  'github', // .github/ templates and settings (not workflows: use `ci`)
  'release',
];

/** @type {import('@commitlint/types').UserConfig} */
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'header-max-length': [2, 'always', 72],
    'scope-enum': [2, 'always', scopes],
    'body-max-line-length': [1, 'always', 72],
    'footer-max-line-length': [1, 'always', 72],
  },
};
