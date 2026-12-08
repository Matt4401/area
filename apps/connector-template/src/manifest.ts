import type { ConnectorManifest } from '@area/contracts';

/**
 * What this connector offers. Validated at boot: an invalid manifest stops the
 * startup. Actions and REActions are added here (epics #36, #37).
 */
export const manifest = {
  schemaVersion: 1,
  name: 'template',
  actions: [],
  reactions: [],
} satisfies ConnectorManifest;
