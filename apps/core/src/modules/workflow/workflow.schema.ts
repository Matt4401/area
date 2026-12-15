import type { WorkflowGraph, WorkflowLayout } from '@area/contracts';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// Tables of the workflow module go here; no other module imports this file (ADR-0006).

export const workflowStatuses = ['draft', 'valid'] as const;

/** A user's workflow (ADR-0022). */
export const workflows = pgTable(
  'workflows',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** The owner, an identity user id. No foreign key: none crosses modules (ADR-0006). */
    userId: uuid('user_id').notNull(),
    name: text().notNull(),
    /** Result of the last validation, stored so a list needs no revalidation. */
    status: text({ enum: workflowStatuses }).notNull(),
    enabled: boolean().notNull().default(false),
    /**
     * When the current trigger started being polled: set on enable and when a save changes the
     * trigger node of an enabled workflow, cleared on disable. The scheduler sends it in each
     * tick, and nothing older fires (ADR-0025).
     */
    enabledAt: timestamp('enabled_at', { withTimezone: true }),
    /** Checked on every replace so two editors never overwrite each other silently. */
    version: integer().notNull().default(1),
    graph: jsonb().$type<WorkflowGraph>().notNull(),
    /** Node positions for the Builder; never validated nor read by the engine (#246). */
    layout: jsonb().$type<WorkflowLayout>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    // A draft cannot be enabled.
    check('workflows_enabled_needs_valid', sql`${table.status} = 'valid' OR NOT ${table.enabled}`),
    check('workflows_status_known', sql`${table.status} IN ('draft', 'valid')`),
    check(
      'workflows_enabled_at_when_enabled',
      sql`(${table.enabled}) = (${table.enabledAt} IS NOT NULL)`,
    ),
    index('workflows_user_id_idx')
      .on(table.userId)
      .where(sql`${table.deletedAt} IS NULL`),
  ],
);
