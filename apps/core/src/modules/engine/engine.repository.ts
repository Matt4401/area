import { Injectable } from '@nestjs/common';
import { ConfigService } from '@area/config';
import {
  appendLogLines,
  type Decision,
  type NodeStatus,
  type Payload,
  type WorkflowGraph,
} from '@area/contracts';
import { type Db, type DbTransaction, InjectDb } from '@area/db';
import type { Message } from '@area/contracts';
import { and, count, eq, isNotNull, sql } from 'drizzle-orm';
import { redact, toPayload } from './engine.payload.ts';
import {
  nodeResults,
  nodeTries,
  outbox,
  runAttempts,
  runs,
  workflowVersions,
} from './engine.schema.ts';

/** The engine's database, or a transaction on it: the inbox transaction of a message. */
export type Executor = Db | DbTransaction;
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
  async ensureVersion(
    workflowId: string,
    version: number,
    graph: WorkflowGraph,
    tx: Executor = this.db,
  ): Promise<void> {
    await tx.insert(workflowVersions).values({ workflowId, version, graph }).onConflictDoNothing();
  }

  /**
   * Starts a run on `version` with attempt 1. An event already seen returns its run, so one event
   * never starts two runs; `created` tells the caller which case it is.
   */
  async createRun(
    input: NewRun,
    executor: Executor = this.db,
  ): Promise<{ id: string; created: boolean }> {
    return executor.transaction(async (tx) => {
      await tx
        .insert(workflowVersions)
        .values({ workflowId: input.workflowId, version: input.version, graph: input.graph })
        // A no-op update, not DO NOTHING: it locks an existing row so the retention purge cannot
        // delete the version between this statement and the run insert (ADR-0024).
        .onConflictDoUpdate({
          target: [workflowVersions.workflowId, workflowVersions.version],
          set: { createdAt: sql`${workflowVersions.createdAt}` },
        });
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
      await tx.insert(runAttempts).values({ runId: row.id, attempt: 1, version: input.version });
      return { id: row.id, created: true };
    });
  }

  /**
   * Writes a node's state for an attempt. A row that already ended is left alone, so a redelivered
   * or late result never rewrites history: the answer is then `ignored`.
   */
  async writeNodeResult(
    input: NodeResultWrite,
    tx: Executor = this.db,
  ): Promise<'written' | 'ignored'> {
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
      logs: input.logs ? appendLogLines([], input.logs) : null,
      startedAt: input.startedAt ?? null,
      finishedAt: input.finishedAt ?? null,
    };
    const rows = await tx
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

  /**
   * The run with the graph of its current attempt's version, for the walk to read the graph the
   * attempt really runs: a re-run with `useCurrentVersion` runs another version than the run's.
   */
  async getRun(id: string, tx: Executor = this.db) {
    const [row] = await tx
      .select({
        id: runs.id,
        workflowId: runs.workflowId,
        userId: runs.userId,
        attempt: runs.attempt,
        status: runs.status,
        version: runAttempts.version,
        debug: runAttempts.debug,
        graph: workflowVersions.graph,
      })
      .from(runs)
      .innerJoin(
        runAttempts,
        and(eq(runAttempts.runId, runs.id), eq(runAttempts.attempt, runs.attempt)),
      )
      .innerJoin(
        workflowVersions,
        and(
          eq(workflowVersions.workflowId, runs.workflowId),
          eq(workflowVersions.version, runAttempts.version),
        ),
      )
      .where(eq(runs.id, id));
    return row;
  }

  /** The stored graph of a version. */
  async graphOf(workflowId: string, version: number, tx: Executor = this.db) {
    const [row] = await tx
      .select({ graph: workflowVersions.graph })
      .from(workflowVersions)
      .where(
        and(eq(workflowVersions.workflowId, workflowId), eq(workflowVersions.version, version)),
      );
    return row?.graph;
  }

  /**
   * The run row, locked until the transaction ends, so two re-runs of one run never both start
   * an attempt (one live attempt per run, ADR-0024).
   */
  async lockRun(id: string, tx: Executor) {
    const [row] = await tx.select().from(runs).where(eq(runs.id, id)).for('update');
    return row;
  }

  /** The node rows of an attempt, payloads included: what a re-run of the failed part reuses. */
  attemptResults(runId: string, attempt: number, tx: Executor = this.db) {
    return tx
      .select()
      .from(nodeResults)
      .where(and(eq(nodeResults.runId, runId), eq(nodeResults.attempt, attempt)));
  }

  /** The attempt a run is on, with the version it runs. */
  async currentAttempt(runId: string, attempt: number, tx: Executor = this.db) {
    const [row] = await tx
      .select()
      .from(runAttempts)
      .where(and(eq(runAttempts.runId, runId), eq(runAttempts.attempt, attempt)));
    return row;
  }

  /**
   * Starts attempt `attempt` of a run that ended: the run is `running` again on the new attempt,
   * and the version it runs is stored (written on first use, like a new run's).
   */
  async startAttempt(
    input: {
      runId: string;
      workflowId: string;
      attempt: number;
      mode: 'all' | 'failed';
      version: number;
      graph: WorkflowGraph;
      debug: boolean;
    },
    tx: Executor,
  ): Promise<void> {
    await tx
      .insert(workflowVersions)
      .values({ workflowId: input.workflowId, version: input.version, graph: input.graph })
      .onConflictDoUpdate({
        target: [workflowVersions.workflowId, workflowVersions.version],
        set: { createdAt: sql`${workflowVersions.createdAt}` },
      });
    await tx.insert(runAttempts).values({
      runId: input.runId,
      attempt: input.attempt,
      mode: input.mode,
      version: input.version,
      debug: input.debug,
    });
    await tx
      .update(runs)
      .set({ attempt: input.attempt, status: 'running', finishedAt: null })
      .where(eq(runs.id, input.runId));
  }

  /**
   * Copies a node's ended row from an earlier attempt into a new one, as stored: a re-run of the
   * failed part reads the outputs it reuses from its own attempt, and its canvas shows them.
   */
  async copyResult(row: typeof nodeResults.$inferSelect, attempt: number, tx: Executor) {
    await tx
      .insert(nodeResults)
      .values({ ...row, attempt })
      .onConflictDoNothing();
  }

  /** Ends a run and its current attempt; a run that already ended keeps its outcome. */
  async finishRun(
    id: string,
    attempt: number,
    status: 'succeeded' | 'failed',
    executor: Executor = this.db,
  ): Promise<void> {
    const finishedAt = new Date();
    await executor.transaction(async (tx) => {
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

  /** Records one try; false when it was already recorded (a redelivered or concurrent result). */
  async writeTry(input: TryWrite, tx: Executor = this.db): Promise<boolean> {
    const rows = await tx
      .insert(nodeTries)
      .values(input)
      .onConflictDoNothing()
      .returning({ try: nodeTries.try });
    return rows.length > 0;
  }

  /** The node's row, and how many tries are recorded for it. */
  async getNode(runId: string, attempt: number, nodeId: string, tx: Executor = this.db) {
    const [row] = await tx
      .select({ status: nodeResults.status })
      .from(nodeResults)
      .where(
        and(
          eq(nodeResults.runId, runId),
          eq(nodeResults.attempt, attempt),
          eq(nodeResults.nodeId, nodeId),
        ),
      );
    if (!row) return undefined;
    const [{ tries }] = (await tx
      .select({ tries: count() })
      .from(nodeTries)
      .where(
        and(
          eq(nodeTries.runId, runId),
          eq(nodeTries.attempt, attempt),
          eq(nodeTries.nodeId, nodeId),
        ),
      )) as [{ tries: number }];
    return { status: row.status, tries };
  }

  /**
   * Ends a node that is still `running`. Only the columns of the ending change, so the input
   * written when the node started stays. Returns false when the node had already ended.
   */
  async endNode(
    input: {
      runId: string;
      attempt: number;
      nodeId: string;
      status: 'succeeded' | 'failed';
      output?: unknown;
      error?: NodeResultWrite['error'];
      deadLettered?: boolean;
    },
    tx: Executor = this.db,
  ): Promise<boolean> {
    const rows = await tx
      .update(nodeResults)
      .set({
        status: input.status,
        output: input.output === undefined ? null : toPayload(input.output, none, this.maxBytes),
        error: input.error ? (redact(input.error, none) as typeof input.error) : null,
        deadLettered: input.deadLettered ?? false,
        finishedAt: new Date(),
      })
      .where(
        and(
          eq(nodeResults.runId, input.runId),
          eq(nodeResults.attempt, input.attempt),
          eq(nodeResults.nodeId, input.nodeId),
          eq(nodeResults.status, 'running'),
        ),
      )
      .returning({ nodeId: nodeResults.nodeId });
    return rows.length > 0;
  }

  /** Adds debug lines to a node's logs, scrubbed and within the cap (#230). */
  async appendLogs(
    key: { runId: string; attempt: number; nodeId: string },
    lines: readonly string[],
    tx: Executor = this.db,
  ): Promise<void> {
    if (lines.length === 0) return;
    const where = and(
      eq(nodeResults.runId, key.runId),
      eq(nodeResults.attempt, key.attempt),
      eq(nodeResults.nodeId, key.nodeId),
    );
    const [row] = await tx.select({ logs: nodeResults.logs }).from(nodeResults).where(where);
    if (!row) return;
    await tx
      .update(nodeResults)
      .set({ logs: appendLogLines(row.logs ?? [], lines) })
      .where(where);
  }

  /** The stored output of every node that succeeded in the attempt, by node id. */
  async outputs(runId: string, attempt: number, tx: Executor = this.db) {
    const rows = await tx
      .select({ nodeId: nodeResults.nodeId, output: nodeResults.output })
      .from(nodeResults)
      .where(
        and(
          eq(nodeResults.runId, runId),
          eq(nodeResults.attempt, attempt),
          eq(nodeResults.status, 'succeeded'),
          isNotNull(nodeResults.output),
        ),
      );
    return Object.fromEntries(rows.map((r) => [r.nodeId, r.output!]));
  }

  /**
   * The reaction job as published for a try, resolved params included: a retry or a dead letter
   * sends it again unchanged, because the stored `input` is a redacted copy.
   * shortcut: scans the outbox by JSON fields without an index, add one if its volume grows.
   */
  async findJob(
    key: { runId: string; attempt: number; nodeId: string; try: number },
    tx: Executor = this.db,
  ) {
    const [row] = await tx
      .select({ message: outbox.message })
      .from(outbox)
      .where(
        and(
          eq(outbox.pattern, 'reaction.job.v1'),
          sql`${outbox.message}->'payload'->>'runId' = ${key.runId}`,
          sql`(${outbox.message}->'payload'->>'attempt')::int = ${key.attempt}`,
          sql`${outbox.message}->'payload'->>'nodeId' = ${key.nodeId}`,
          sql`(${outbox.message}->'payload'->>'try')::int = ${key.try}`,
        ),
      );
    return row?.message as Message<'reaction.job.v1'> | undefined;
  }
}
