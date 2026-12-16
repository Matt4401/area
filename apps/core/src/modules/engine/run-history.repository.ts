import { Injectable } from '@nestjs/common';
import type { RunStatus, RunSummary } from '@area/contracts';
import { type Db, InjectDb } from '@area/db';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { nodeResults, nodeTries, runAttempts, runs, workflowVersions } from './engine.schema.ts';

/** Where a page of runs ends: the last row's start time (as PostgreSQL prints it) and id. */
export interface RunCursor {
  startedAt: string;
  id: string;
}

export interface RunListPage {
  items: RunSummary[];
  /** Null on the last page. */
  next: RunCursor | null;
}

/**
 * Read side of the run tables for the run history API (epic #225). The walk keeps using
 * EngineRepository; this one never writes.
 */
@Injectable()
export class RunHistoryRepository {
  constructor(@InjectDb('engine') private readonly db: Db) {}

  /**
   * A workflow's runs, newest first. Keyset pagination on `(started_at, id)`, so a run that starts
   * while a client pages through never shifts or repeats a row. The cursor keeps PostgreSQL's
   * microseconds, which a JavaScript date would round away.
   */
  async list(
    workflowId: string,
    options: { limit: number; status?: RunStatus; after?: RunCursor },
  ): Promise<RunListPage> {
    const { limit, status, after } = options;
    const rows = await this.db
      .select({
        id: runs.id,
        workflowId: runs.workflowId,
        version: runs.version,
        status: runs.status,
        attempt: runs.attempt,
        eventKey: runs.eventKey,
        action: sql<string>`${workflowVersions.graph}->'nodes'->'trigger'->>'ref'`,
        startedAt: runs.startedAt,
        startedAtText: sql<string>`${runs.startedAt}::text`,
        finishedAt: runs.finishedAt,
        errorCode: sql<string | null>`(
          select ${nodeResults.error}->>'code' from ${nodeResults}
          where ${nodeResults.runId} = ${runs.id} and ${nodeResults.attempt} = ${runs.attempt}
            and ${nodeResults.status} = 'failed'
          order by ${nodeResults.finishedAt} limit 1)`,
      })
      .from(runs)
      .innerJoin(
        workflowVersions,
        and(
          eq(workflowVersions.workflowId, runs.workflowId),
          eq(workflowVersions.version, runs.version),
        ),
      )
      .where(
        and(
          eq(runs.workflowId, workflowId),
          status ? eq(runs.status, status) : undefined,
          after
            ? sql`(${runs.startedAt}, ${runs.id}) < (${after.startedAt}::timestamptz, ${after.id}::uuid)`
            : undefined,
        ),
      )
      .orderBy(desc(runs.startedAt), desc(runs.id))
      .limit(limit + 1);

    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map((row) => ({
        id: row.id,
        workflowId: row.workflowId,
        version: row.version,
        status: row.status,
        attempt: row.attempt,
        trigger: { action: row.action, eventKey: row.eventKey },
        startedAt: row.startedAt.toISOString(),
        finishedAt: row.finishedAt?.toISOString() ?? null,
        errorCode: row.status === 'failed' ? row.errorCode : null,
      })),
      next: rows.length > limit && last ? { startedAt: last.startedAtText, id: last.id } : null,
    };
  }

  /** The run row with the summary fields of its current attempt; undefined when unknown. */
  async run(id: string) {
    const [row] = await this.db
      .select({
        id: runs.id,
        workflowId: runs.workflowId,
        userId: runs.userId,
        version: runs.version,
        status: runs.status,
        attempt: runs.attempt,
        eventKey: runs.eventKey,
        action: sql<string>`${workflowVersions.graph}->'nodes'->'trigger'->>'ref'`,
        startedAt: runs.startedAt,
        finishedAt: runs.finishedAt,
        purgedAt: runs.purgedAt,
      })
      .from(runs)
      .innerJoin(
        workflowVersions,
        and(
          eq(workflowVersions.workflowId, runs.workflowId),
          eq(workflowVersions.version, runs.version),
        ),
      )
      .where(eq(runs.id, id));
    return row;
  }

  /** Every attempt of a run, oldest first. */
  attempts(runId: string) {
    return this.db
      .select({
        attempt: runAttempts.attempt,
        mode: runAttempts.mode,
        version: runAttempts.version,
        status: runAttempts.status,
        debug: runAttempts.debug,
        startedAt: runAttempts.startedAt,
        finishedAt: runAttempts.finishedAt,
      })
      .from(runAttempts)
      .where(eq(runAttempts.runId, runId))
      .orderBy(asc(runAttempts.attempt));
  }

  /** The stored graph of a version; every attempt's version has one (foreign key of its run). */
  async graph(workflowId: string, version: number) {
    const [row] = await this.db
      .select({ graph: workflowVersions.graph })
      .from(workflowVersions)
      .where(
        and(eq(workflowVersions.workflowId, workflowId), eq(workflowVersions.version, version)),
      );
    return row?.graph;
  }

  /** The node rows of one attempt, with how many tries each recorded. No payload, no logs. */
  nodeSummaries(runId: string, attempt: number) {
    return this.db
      .select({
        nodeId: nodeResults.nodeId,
        status: nodeResults.status,
        startedAt: nodeResults.startedAt,
        finishedAt: nodeResults.finishedAt,
        error: nodeResults.error,
        deadLettered: nodeResults.deadLettered,
        skippedBy: nodeResults.skippedBy,
        branch: sql<'then' | 'else' | null>`${nodeResults.decision}->>'branch'`,
        tries: sql<number>`(
          select count(*)::int from ${nodeTries}
          where ${nodeTries.runId} = ${nodeResults.runId} and ${nodeTries.attempt} = ${nodeResults.attempt}
            and ${nodeTries.nodeId} = ${nodeResults.nodeId})`,
      })
      .from(nodeResults)
      .where(and(eq(nodeResults.runId, runId), eq(nodeResults.attempt, attempt)));
  }

  /** One node's full row in one attempt, and its tries in order; undefined without a row. */
  async node(runId: string, attempt: number, nodeId: string) {
    const key = (t: typeof nodeResults | typeof nodeTries) =>
      and(eq(t.runId, runId), eq(t.attempt, attempt), eq(t.nodeId, nodeId));
    const [row] = await this.db.select().from(nodeResults).where(key(nodeResults));
    if (!row) return undefined;
    const tries = await this.db
      .select()
      .from(nodeTries)
      .where(key(nodeTries))
      .orderBy(asc(nodeTries.try));
    return { ...row, tries };
  }
}
