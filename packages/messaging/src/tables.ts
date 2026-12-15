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
