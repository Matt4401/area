// This connector's Drizzle tables (ADR-0004, ADR-0005), private to it. Keep
// them in schema `public`: the runtime role gets no rights elsewhere. Then run
// `pnpm db:generate -- --name <change>` from the repository root and commit
// the generated migration with the schema change (packages/db/README.md).
//
// import { pgTable, text, uuid } from 'drizzle-orm/pg-core';
// export const deliveries = pgTable('deliveries', { id: uuid().primaryKey().defaultRandom() });

// ADR-0008: messages to core leave through the outbox, and each job is run
// once through `job_results`. ADR-0025: each polled trigger keeps its cursor
// in `trigger_cursors` and the keys it emitted in `trigger_events`. Keep this line.
export {
  jobResults,
  outbox,
  processedMessages,
  triggerCursors,
  triggerEvents,
} from '@area/messaging/tables';
