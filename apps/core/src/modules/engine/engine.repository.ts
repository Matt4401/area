import { Injectable } from '@nestjs/common';
import { ConfigService } from '@area/config';
import type { Decision, NodeStatus, Payload, WorkflowGraph } from '@area/contracts';
import { type Db, InjectDb } from '@area/db';
import { and, eq, sql } from 'drizzle-orm';
import { redact, toPayload } from './engine.payload.ts';
import { nodeResults, nodeTries, runAttempts, runs, workflowVersions } from './engine.schema.ts';

type Redactable = ReadonlySet<string>;
const none: Redactable = new Set();

export interface NewRun {
  workflowId: string;
  version: number;
  userId: string;
  graph: WorkflowGraph;
  eventKey: string;
  trigger: unknown;
  /** Keys the catalogue marks `sensitive`, redacted on top of the built-in denylist. */
  sensitive?: Redactable;
}

export interface NodeResultWrite {
  runId: string;
  attempt: number;
  nodeId: string;
  status: NodeStatus;
  input?: unknown;
  output?: unknown;
  decision?: Decision;
  error?: { code: string; message: string; retryable: boolean };
  deadLettered?: boolean;
  skippedBy?: string;
  logs?: string[];
  startedAt?: Date;
  finishedAt?: Date;
  sensitive?: Redactable;
}

export type TryWrite = typeof nodeTries.$inferInsert;

/** The only code that reads or writes the engine's run tables (ADR-0006). */
@Injectable()
export class EngineRepository {
  private readonly maxBytes: number;

  constructor(
    @InjectDb('engine') private readonly db: Db,
    config: ConfigService,
  ) {
    this.maxBytes = config.getOrThrow<number>('RUN_VALUE_MAX_BYTES');
  }

  /** Writes the version's graph the first time it is needed; an existing row is never touched. */
  async ensureVersion(workflowId: string, version: number, graph: WorkflowGraph): Promise<void> {
    await this.db
      .insert(workflowVersions)
      .values({ workflowId, version, graph })
      .onConflictDoNothing();
  }

  /**
   * Starts a run on `version` with attempt 1. An event already seen returns its run, so one event
   * never starts two runs; `created` tells the caller which case it is.
   */
  async createRun(input: NewRun): Promise<{ id: string; created: boolean }> {
    return this.db.transaction(async (tx) => {
      await tx
        .insert(workflowVersions)
        .values({ workflowId: input.workflowId, version: input.version, graph: input.graph })
        .onConflictDoNothing();
      const [row] = await tx
        .insert(runs)
        .values({
          workflowId: input.workflowId,
          version: input.version,
          userId: input.userId,
          eventKey: input.eventKey,
          trigger: toPayload(input.trigger, input.sensitive ?? none, this.maxBytes),
        })
        .onConflictDoNothing()
        .returning({ id: runs.id });
      if (!row) {
        const [existing] = await tx
          .select({ id: runs.id })
          .from(runs)
          .where(and(eq(runs.workflowId, input.workflowId), eq(runs.eventKey, input.eventKey)));
        return { id: existing!.id, created: false };
      }
      await tx.insert(runAttempts).values({ runId: row.id, attempt: 1 });
      return { id: row.id, created: true };
    });
  }

  /**
   * Writes a node's state for an attempt. A row that already ended is left alone, so a redelivered
   * or late result never rewrites history: the answer is then `ignored`.
   */
  async writeNodeResult(input: NodeResultWrite): Promise<'written' | 'ignored'> {
    const sensitive = input.sensitive ?? none;
    const payload = (value: unknown): Payload | null =>
      value === undefined ? null : toPayload(value, sensitive, this.maxBytes);
    const values = {
      status: input.status,
      input: payload(input.input),
      output: payload(input.output),
      decision: input.decision ? (redact(input.decision, sensitive) as Decision) : null,
      error: input.error ? (redact(input.error, sensitive) as typeof input.error) : null,
      deadLettered: input.deadLettered ?? false,
      skippedBy: input.skippedBy ?? null,
      logs: input.logs ? (redact(input.logs, sensitive) as string[]) : null,
      startedAt: input.startedAt ?? null,
      finishedAt: input.finishedAt ?? null,
    };
    const rows = await this.db
      .insert(nodeResults)
      .values({ runId: input.runId, attempt: input.attempt, nodeId: input.nodeId, ...values })
      .onConflictDoUpdate({
        target: [nodeResults.runId, nodeResults.attempt, nodeResults.nodeId],
        set: values,
        setWhere: sql`${nodeResults.status} IN ('pending', 'running')`,
      })
      .returning({ nodeId: nodeResults.nodeId });
    return rows.length > 0 ? 'written' : 'ignored';
  }

  /** The run with the graph of its version, for the walk to read the graph the run really has. */
  async getRun(id: string) {
    const [row] = await this.db
      .select({
        id: runs.id,
        userId: runs.userId,
        attempt: runs.attempt,
        status: runs.status,
        graph: workflowVersions.graph,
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

  /** Ends a run and its current attempt; a run that already ended keeps its outcome. */
  async finishRun(id: string, attempt: number, status: 'succeeded' | 'failed'): Promise<void> {
    const finishedAt = new Date();
    await this.db.transaction(async (tx) => {
      await tx
        .update(runs)
        .set({ status, finishedAt })
        .where(and(eq(runs.id, id), eq(runs.status, 'running')));
      await tx
        .update(runAttempts)
        .set({ status, finishedAt })
        .where(
          and(
            eq(runAttempts.runId, id),
            eq(runAttempts.attempt, attempt),
            eq(runAttempts.status, 'running'),
          ),
        );
    });
  }

  /** Records one try; a redelivered result for the same try changes nothing. */
  async writeTry(input: TryWrite): Promise<void> {
    await this.db.insert(nodeTries).values(input).onConflictDoNothing();
  }
}
