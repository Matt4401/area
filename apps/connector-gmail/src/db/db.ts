import type { ConnectorDb } from '@area/connector-kit';

/**
 * This connector's own database and roles (ADR-0004), created by the
 * `connector-gmail-db-bootstrap` Compose service. Inject it with
 * `@InjectDb(db.name)`.
 */
export const db = {
  name: 'connector_gmail',
  envPrefix: 'CONNECTOR_GMAIL',
} as const satisfies ConnectorDb;
