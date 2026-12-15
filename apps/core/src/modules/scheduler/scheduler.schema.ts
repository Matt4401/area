import { index, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';

// Tables of the scheduler module go here; no other module imports this file (ADR-0006).

/**
 * One row per enabled trigger: when it is next polled (ADR-0025). Reconciled with the enabled
 * workflows on every sweep, so it never drifts from them for longer than one sweep.
 */
export const pollSchedule = pgTable(
  'poll_schedule',
  {
    /** The trigger id (the workflow id at the MVP, #288). No foreign key: none crosses modules. */
    triggerId: uuid('trigger_id').primaryKey(),
    /** Copied from the workflow: a newer value polls at once and resets the connector's cursor. */
    enabledAt: timestamp('enabled_at', { withTimezone: true }).notNull(),
    nextPollAt: timestamp('next_poll_at', { withTimezone: true }).notNull(),
  },
  (table) => [index('poll_schedule_next_poll_at_idx').on(table.nextPollAt)],
);
