import { pgTable, serial, text } from 'drizzle-orm/pg-core';

// Test-only schema of a consuming service: its own table plus the outbox and
// inbox fragments, generated into its migrations like any service would.
export { outbox, processedMessages } from '../../../src/tables.ts';

export const events = pgTable('events', {
  id: serial().primaryKey(),
  key: text().notNull().unique(),
});
