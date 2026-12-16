// Tables of the engine module go here; no other module imports this file (ADR-0006).
import {
  attemptModes,
  type Decision,
  type NodeStatus,
  type Payload,
  type WorkflowGraph,
  type jobError,
  nodeStatuses,
  runStatuses,
} from '@area/contracts';
import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

// ADR-0008: the engine publishes reaction jobs through its outbox and processes
// detected events and job results once, through its inbox.
export { outbox, processedMessages } from '@area/messaging/tables';

const at = (name: string) => timestamp(name, { withTimezone: true });
const inList = (list: readonly string[]) => sql.raw(list.map((s) => `'${s}'`).join(', '));

/**
 * The graph a run executed (ADR-0024). Written once, by the first run on a version, and never
 * changed, so history and re-runs read the graph the run really had.
 */
export const workflowVersions = pgTable(
  'workflow_versions',
  {
    /** No foreign key: `workflows` belongs to another module (ADR-0006). */
    workflowId: uuid('workflow_id').notNull(),
    version: integer().notNull(),
    graph: jsonb().$type<WorkflowGraph>().notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.workflowId, t.version] })],
);

/** One execution of a workflow, started by one accepted trigger event (ADR-0024). */
export const runs = pgTable(
  'runs',
  {
    id: uuid().primaryKey().defaultRandom(),
    workflowId: uuid('workflow_id').notNull(),
    version: integer().notNull(),
    /** The workflow's owner, copied at creation: ownership checks never read `workflows`. */
    userId: uuid('user_id').notNull(),
    /** The detected event's key: one event never starts two runs. */
    eventKey: text('event_key').notNull(),
    /** The stored trigger payload, replayed by re-run all; null once purged. */
    trigger: jsonb().$type<Payload>(),
    status: text({ enum: runStatuses }).notNull().default('running'),
    /** The current attempt; a re-run adds one. */
    attempt: integer().notNull().default(1),
    startedAt: at('started_at').notNull().defaultNow(),
    finishedAt: at('finished_at'),
    /** When the retention job nulled `trigger` (ADR-0024); null while it is kept. */
    purgedAt: at('purged_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.workflowId, t.version],
      foreignColumns: [workflowVersions.workflowId, workflowVersions.version],
    }),
    unique('runs_event_key_unique').on(t.workflowId, t.eventKey),
    check('runs_status_known', sql`${t.status} IN (${inList(runStatuses)})`),
    index('runs_user_started_idx').on(t.userId, t.startedAt.desc()),
    // The run list of a workflow pages newest first on (started_at, id) (#227).
    index('runs_workflow_started_idx').on(t.workflowId, t.startedAt.desc(), t.id.desc()),
  ],
);

/** One try of the whole run: the first one, then each re-run. */
export const runAttempts = pgTable(
  'run_attempts',
  {
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    attempt: integer().notNull(),
    /** How the attempt started: the trigger event, or a re-run of every node or the failed part. */
    mode: text({ enum: attemptModes }).notNull().default('initial'),
    /**
     * The workflow version the attempt runs: the run's own, or the current one for a re-run with
     * `useCurrentVersion`. Its graph is in `workflow_versions`.
     */
    version: integer().notNull(),
    /** The attempt records verbose, token-free logs (#230). */
    debug: boolean().notNull().default(false),
    status: text({ enum: runStatuses }).notNull().default('running'),
    startedAt: at('started_at').notNull().defaultNow(),
    finishedAt: at('finished_at'),
  },
  (t) => [
    primaryKey({ columns: [t.runId, t.attempt] }),
    check('run_attempts_status_known', sql`${t.status} IN (${inList(runStatuses)})`),
    check('run_attempts_mode_known', sql`${t.mode} IN (${inList(attemptModes)})`),
  ],
);

/** The state of one node in one attempt; every node of the version has a row (ADR-0024). */
export const nodeResults = pgTable(
  'node_results',
  {
    runId: uuid('run_id').notNull(),
    attempt: integer().notNull(),
    nodeId: text('node_id').notNull(),
    status: text({ enum: nodeStatuses }).notNull().$type<NodeStatus>(),
    input: jsonb().$type<Payload>(),
    output: jsonb().$type<Payload>(),
    decision: jsonb().$type<Decision>(),
    error: jsonb().$type<z.infer<typeof jobError>>(),
    deadLettered: boolean('dead_lettered').notNull().default(false),
    skippedBy: text('skipped_by'),
    logs: jsonb().$type<string[]>(),
    startedAt: at('started_at'),
    finishedAt: at('finished_at'),
    /** When the retention job nulled `input`, `output` and `logs` (ADR-0024); null while kept. */
    purgedAt: at('purged_at'),
  },
  (t) => [
    primaryKey({ columns: [t.runId, t.attempt, t.nodeId] }),
    foreignKey({
      columns: [t.runId, t.attempt],
      foreignColumns: [runAttempts.runId, runAttempts.attempt],
    }).onDelete('cascade'),
    check('node_results_status_known', sql`${t.status} IN (${inList(nodeStatuses)})`),
  ],
);

/** One result message per try of a job; a redelivered one hits the primary key. */
export const nodeTries = pgTable(
  'node_tries',
  {
    runId: uuid('run_id').notNull(),
    attempt: integer().notNull(),
    nodeId: text('node_id').notNull(),
    try: integer().notNull(),
    startedAt: at('started_at').notNull(),
    durationMs: integer('duration_ms').notNull(),
    errorCode: text('error_code'),
    /** Backoff before the next try; null on the last one. */
    delayMs: integer('delay_ms'),
  },
  (t) => [
    primaryKey({ columns: [t.runId, t.attempt, t.nodeId, t.try] }),
    foreignKey({
      columns: [t.runId, t.attempt, t.nodeId],
      foreignColumns: [nodeResults.runId, nodeResults.attempt, nodeResults.nodeId],
    }).onDelete('cascade'),
  ],
);
