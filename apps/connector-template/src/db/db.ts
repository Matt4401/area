import type { ConnectorDb } from '@area/connector-kit';

/**
 * This connector's own database and roles (ADR-0004), created by the
 * `connector-template-db-bootstrap` Compose service. Inject it with
 * `@InjectDb(db.name)`.
 */
export const db = {
  name: 'connector_template',
  envPrefix: 'CONNECTOR_TEMPLATE',
} as const satisfies ConnectorDb;
