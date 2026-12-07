import { pgTable, serial, text } from 'drizzle-orm/pg-core';

// Test-only schema: migrated into two databases to prove DbModule isolation.
export const notes = pgTable('notes', {
  id: serial().primaryKey(),
  body: text().notNull(),
});
