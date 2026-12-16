import type { ConnectorDb } from '@area/connector-kit';

/**
 * This connector's own database and roles (ADR-0004), created by the
 * `connector-discord-db-bootstrap` Compose service. Inject it with
 * `@InjectDb(db.name)`.
 */
export const db = {
  name: 'connector_discord',
  envPrefix: 'CONNECTOR_DISCORD',
} as const satisfies ConnectorDb;
