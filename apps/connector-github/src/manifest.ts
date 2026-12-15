import type { ConnectorManifest } from '@area/contracts';

/**
 * What this connector offers, published to core at every startup and served
 * to the clients in about.json. Validated at boot: an invalid manifest stops
 * the startup. Fields and parameter types:
 * apps/docs/src/reference/about-json.md. Actions and REActions are added
 * here (epic #36).
 *
 * GitHub is a GitHub App (ADR-0023): its permissions are set on the app's
 * registration, so `scopes` stays empty. GitHub has no RFC 7009 revocation
 * endpoint, so there is no `revocationUrl`.
 */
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
  actions: [],
  reactions: [],
} satisfies ConnectorManifest;
