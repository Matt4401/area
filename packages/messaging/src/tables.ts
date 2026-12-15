import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

// Table fragments a service adds to its own Drizzle schema, so that
// `pnpm db:generate` writes them into its migrations (ADR-0005, ADR-0008):
//
//   export { outbox, processedMessages } from '@area/messaging';

/**
 * Messages written in the same transaction as the change they follow, then
 * published by the relay. `id` is the message id, so the consumer's inbox
 * recognises a republished one.
 */
export const outbox = pgTable(
  'outbox',
  {
    id: uuid().primaryKey(),
    queue: text().notNull(),
    pattern: text().notNull(),
    message: jsonb().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (t) => [
    // The relay reads unsent rows in order; the purge reads sent ones.
    index('outbox_unsent_idx')
      .on(t.createdAt)
      .where(sql`${t.sentAt} is null`),
    index('outbox_sent_idx').on(t.sentAt),
  ],
);

/** Ids of the messages a consumer has processed: its inbox (exactly-once processing). */
export const processedMessages = pgTable(
  'processed_messages',
  {
    messageId: uuid('message_id').primaryKey(),
    processedAt: timestamp('processed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('processed_messages_processed_at_idx').on(t.processedAt)],
);

/**
 * One row per try of a reaction job a connector has claimed (ADR-0024): the
 * job's idempotency key, and its result once done. A redelivered job replays
 * `result` instead of running again; a row still `running` after a restart is
 * reported `interrupted`.
 */
export const jobResults = pgTable(
  'job_results',
  {
    runId: uuid('run_id').notNull(),
    attempt: integer().notNull(),
    nodeId: text('node_id').notNull(),
    try: integer().notNull(),
    status: text({ enum: ['running', 'done'] })
      .notNull()
      .default('running'),
    result: jsonb(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.runId, t.attempt, t.nodeId, t.try] }),
    index('job_results_created_at_idx').on(t.createdAt),
  ],
);

/**
 * Where each trigger a connector polls stands (ADR-0025): its opaque cursor, owned by the
 * Action, the `enabledAt` it was polled from, and until when the provider asked to wait. Its row
 * is locked while a poll runs, so one trigger is never polled twice at once.
 */
export const triggerCursors = pgTable('trigger_cursors', {
  triggerId: uuid('trigger_id').primaryKey(),
  enabledAt: timestamp('enabled_at', { withTimezone: true }).notNull(),
  /** Null before the first poll and after a reset: the Action starts from `enabledAt`. */
  cursor: jsonb(),
  /** Ticks before this are skipped (HTTP 429 `Retry-After`). */
  retryAfter: timestamp('retry_after', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Keys of the events a trigger already emitted: an event is emitted once, even when a poll is
 * replayed or the cursor reset (ADR-0025). Pruned after the retention, once the cursor is past them.
 */
export const triggerEvents = pgTable(
  'trigger_events',
  {
    triggerId: uuid('trigger_id').notNull(),
    eventKey: text('event_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.triggerId, t.eventKey] }),
    index('trigger_events_created_at_idx').on(t.createdAt),
  ],
);
