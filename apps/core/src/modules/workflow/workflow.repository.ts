import { Injectable } from '@nestjs/common';
import { workflowGraph, workflowLayout } from '@area/contracts';
import { type Db, InjectDb } from '@area/db';
import { and, count, desc, eq, isNull, sql } from 'drizzle-orm';
import { workflows } from './workflow.schema.ts';

type Row = typeof workflows.$inferSelect;
export type Workflow = Row;
/** What a list shows: no graph. */
export type WorkflowSummary = Omit<Row, 'graph' | 'layout' | 'userId' | 'createdAt' | 'deletedAt'>;
export type WorkflowDraft = Pick<Row, 'name' | 'status' | 'graph' | 'layout'>;
export type ReplaceResult =
  { ok: true; workflow: Workflow } | { ok: false; reason: 'not_found' | 'stale' };

const summary = {
  id: workflows.id,
  name: workflows.name,
  status: workflows.status,
  enabled: workflows.enabled,
  version: workflows.version,
  updatedAt: workflows.updatedAt,
};

/** Every read and write is scoped to one user and hides soft-deleted rows. */
const mine = (userId: string, id: string) =>
  and(eq(workflows.userId, userId), eq(workflows.id, id), isNull(workflows.deletedAt));

/** A stored graph is parsed again: a row edited by hand fails loudly instead of leaking out. */
const parsed = (row: Row): Workflow => ({
  ...row,
  graph: workflowGraph.parse(row.graph),
  layout: workflowLayout.parse(row.layout),
});

/**
 * A draft cannot be enabled: the table refuses `enabled` with `status = 'draft'`, so callers
 * validate first and set status and enabled together.
 */
@Injectable()
export class WorkflowRepository {
  constructor(@InjectDb('workflow') private readonly db: Db) {}

  async create(userId: string, draft: WorkflowDraft): Promise<Workflow> {
    const [row] = await this.db
      .insert(workflows)
      .values({ ...draft, userId })
      .returning();
    return parsed(row!);
  }

  /** Live workflows of the user. */
  async count(userId: string): Promise<number> {
    const [row] = await this.db
      .select({ n: count() })
      .from(workflows)
      .where(and(eq(workflows.userId, userId), isNull(workflows.deletedAt)));
    return row?.n ?? 0;
  }

  list(userId: string): Promise<WorkflowSummary[]> {
    return this.db
      .select(summary)
      .from(workflows)
      .where(and(eq(workflows.userId, userId), isNull(workflows.deletedAt)))
      .orderBy(desc(workflows.updatedAt));
  }

  async byId(userId: string, id: string): Promise<Workflow | undefined> {
    const [row] = await this.db.select().from(workflows).where(mine(userId, id));
    return row && parsed(row);
  }

  /** Any user's live workflow, for the engine through `WorkflowReader`. */
  async current(id: string): Promise<Workflow | undefined> {
    const [row] = await this.db
      .select()
      .from(workflows)
      .where(and(eq(workflows.id, id), isNull(workflows.deletedAt)));
    return row && parsed(row);
  }

  /** Replaces name, graph and layout if `version` is still the stored one, and increments it. */
  async replace(
    userId: string,
    id: string,
    version: number,
    draft: WorkflowDraft,
  ): Promise<ReplaceResult> {
    const [row] = await this.db
      .update(workflows)
      .set({ ...draft, version: sql`${workflows.version} + 1`, updatedAt: new Date() })
      .where(and(mine(userId, id), eq(workflows.version, version)))
      .returning();
    if (row) return { ok: true, workflow: parsed(row) };
    return { ok: false, reason: (await this.byId(userId, id)) ? 'stale' : 'not_found' };
  }

  /**
   * Enabling passes `validated`: the version whose graph was just checked. The update only applies
   * to that version, so a save that landed meanwhile is never enabled unvalidated, and it stores
   * `status: 'valid'` with it, which a draft that validates now needs for the table's check.
   * Disabling needs nothing. Returns undefined when there is no such workflow or it moved on.
   */
  async setEnabled(
    userId: string,
    id: string,
    enabled: boolean,
    validated?: { version: number },
  ): Promise<Workflow | undefined> {
    const [row] = await this.db
      .update(workflows)
      .set({ enabled, ...(validated && { status: 'valid' as const }), updatedAt: new Date() })
      .where(and(mine(userId, id), validated && eq(workflows.version, validated.version)))
      .returning();
    return row && parsed(row);
  }

  /** Hides the workflow and disables it, so a deleted workflow never stays enabled. */
  async softDelete(userId: string, id: string): Promise<boolean> {
    const now = new Date();
    const rows = await this.db
      .update(workflows)
      .set({ deletedAt: now, enabled: false, updatedAt: now })
      .where(mine(userId, id))
      .returning({ id: workflows.id });
    return rows.length > 0;
  }
}
