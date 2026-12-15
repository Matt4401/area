import type { ConnectorManifest } from '@area/contracts';

/**
 * What this connector offers, published to core at every startup and served
 * to the clients in about.json. Validated at boot: an invalid manifest stops
 * the startup. Fields and parameter types:
 * apps/docs/src/reference/about-json.md. Actions and REActions are added
 * here (epics #36, #37).
 */
export const manifest = {
  schemaVersion: 1,
  name: 'template',
  version: '0.1.0',
  displayName: { en: 'Template' },
  description: { en: 'What this Service offers, in one sentence.' },
  color: '#6750a4',
  // An SVG logo (16 KB at most), sanitized and served by core.
  // icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">...</svg>',
  // `none`, or `{ type: 'oauth2', scopes, authorizationUrl, tokenUrl, revocationUrl?,
  // authorizationParams? }` when users connect an account (ADR-0023); core then needs
  // OAUTH_<NAME>_CLIENT_ID and _SECRET.
  auth: { type: 'none' },
  actions: [],
  reactions: [],
} satisfies ConnectorManifest;
