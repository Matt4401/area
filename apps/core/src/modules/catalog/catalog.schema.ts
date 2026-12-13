import type { ConnectorManifest } from '@area/contracts';
import { jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

// Tables of the catalog module; no other module imports this file (ADR-0006).

/** The last manifest received from each connector (ADR-0020). */
export const services = pgTable('services', {
  /** Service id, `manifest.name`. */
  name: text().primaryKey(),
  version: text().notNull(),
  /** The manifest without its icon, stored apart once sanitized. */
  manifest: jsonb().$type<Omit<ConnectorManifest, 'icon'>>().notNull(),
  /** Sanitized SVG served at /api/catalog/icons, and its content hash (ADR-0020). */
  iconSvg: text('icon_svg'),
  iconHash: text('icon_hash'),
  /** `occurredAt` of the stored manifest: an older one arriving late never replaces it. */
  publishedAt: timestamp('published_at', { withTimezone: true }).notNull(),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  /** Last manifest or heartbeat received: drives `available`. */
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
});

// Inbox: each manifest message is stored once (ADR-0008).
export { processedMessages } from '@area/messaging/tables';
