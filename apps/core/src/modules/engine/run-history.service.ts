import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  type ListRunsQuery,
  type NodeInspection,
  type NodeStatus,
  type RunDetail,
  type RunNode,
  type RunPage,
  type WorkflowGraph,
  type WorkflowNode,
} from '@area/contracts';
import { z } from 'zod';
import { WorkflowReader } from '#modules/workflow/workflow.reader.ts';
import { type RunCursor, RunHistoryRepository } from './run-history.repository.ts';

const cursorShape = z.strictObject({ startedAt: z.string().min(1).max(64), id: z.uuid() });

/** The opaque `nextCursor`: base64url JSON, so clients never build or parse one. */
export const encodeCursor = (cursor: RunCursor): string =>
  Buffer.from(JSON.stringify(cursor)).toString('base64url');

export function decodeCursor(text: string): RunCursor {
  try {
    const parsed = cursorShape.safeParse(JSON.parse(Buffer.from(text, 'base64url').toString()));
    if (parsed.success && !Number.isNaN(Date.parse(parsed.data.startedAt))) return parsed.data;
  } catch {
    // Not JSON: same answer as a wrong shape.
  }
  throw new BadRequestException({
    code: 'invalid_cursor',
    message: 'The cursor is not one this API returned: start again from the first page',
  });
}

export const workflowNotFound = () =>
  new NotFoundException({ code: 'not_found', message: 'No such workflow' });
export const runNotFound = () =>
  new NotFoundException({ code: 'not_found', message: 'No such run' });
const attemptNotFound = () =>
  new NotFoundException({ code: 'not_found', message: 'The run has no such attempt' });
const nodeNotFound = () =>
  new NotFoundException({ code: 'not_found', message: 'The attempt ran no such node' });

const iso = (date: Date | null) => date?.toISOString() ?? null;

const successors = (node: WorkflowNode): string[] =>
  (node.kind === 'condition' ? [node.then, node.else] : [node.next]).filter(
    (id): id is string => id !== null,
  );

/**
 * The graph's node ids in reading order: depth first from the trigger, `then` before `else`. A
 * node the walk cannot reach (never in a valid graph) comes last, so none is ever dropped.
 */
export function graphOrder(graph: WorkflowGraph): string[] {
  const order: string[] = [];
  const pending = graph.nodes.trigger ? ['trigger'] : [];
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    const node = graph.nodes[id];
    if (!node || order.includes(id)) continue;
    order.push(id);
    pending.push(...successors(node).reverse());
  }
  return [...order, ...Object.keys(graph.nodes).filter((id) => !order.includes(id))];
}

/** A node the walk has not reached has no row: it is `pending` (ADR-0024). */
const pendingNode = (nodeId: string): RunNode => ({
  nodeId,
  status: 'pending',
  startedAt: null,
  finishedAt: null,
  error: null,
  tries: 0,
  deadLettered: false,
  skippedBy: null,
  branch: null,
});

/** The run history API (epic #225). Every read checks ownership first: a stranger gets 404. */
@Injectable()
export class RunHistoryService {
  constructor(
    private readonly workflows: WorkflowReader,
    private readonly history: RunHistoryRepository,
  ) {}

  async list(userId: string, workflowId: string, query: ListRunsQuery): Promise<RunPage> {
    if (!(await this.workflows.owns(userId, workflowId))) throw workflowNotFound();
    const page = await this.history.list(workflowId, {
      limit: query.limit,
      status: query.status,
      after: query.cursor === undefined ? undefined : decodeCursor(query.cursor),
    });
    return { items: page.items, nextCursor: page.next && encodeCursor(page.next) };
  }

  /**
   * The run, its attempts, and every node of one attempt's graph with its status, timings and
   * error: enough to colour a canvas in one call, with no payload.
   */
  async detail(userId: string, runId: string, attempt?: number): Promise<RunDetail> {
    const run = await this.owned(userId, runId);
    const attempts = await this.history.attempts(runId);
    const shown = attempts.find((a) => a.attempt === (attempt ?? run.attempt));
    if (!shown) throw attemptNotFound();
    const graph = (await this.history.graph(run.workflowId, shown.version))!;
    const rows = new Map(
      (await this.history.nodeSummaries(runId, shown.attempt)).map((row) => [row.nodeId, row]),
    );
    // The summary's error is the current attempt's, whichever attempt is shown.
    const current =
      shown.attempt === run.attempt
        ? [...rows.values()]
        : await this.history.nodeSummaries(runId, run.attempt);
    const failed = current.find((row) => row.status === 'failed');
    return {
      id: run.id,
      workflowId: run.workflowId,
      version: run.version,
      status: run.status,
      attempt: run.attempt,
      trigger: { action: run.action, eventKey: run.eventKey },
      startedAt: run.startedAt.toISOString(),
      finishedAt: iso(run.finishedAt),
      errorCode: run.status === 'failed' ? (failed?.error?.code ?? null) : null,
      purgedAt: iso(run.purgedAt),
      attempts: attempts.map((a) => ({
        ...a,
        startedAt: a.startedAt.toISOString(),
        finishedAt: iso(a.finishedAt),
      })),
      shownAttempt: shown.attempt,
      graph,
      nodes: graphOrder(graph).map((nodeId) => {
        const row = rows.get(nodeId);
        if (!row) return pendingNode(nodeId);
        return {
          nodeId,
          status: row.status,
          startedAt: iso(row.startedAt),
          finishedAt: iso(row.finishedAt),
          error: row.error,
          tries: row.tries,
          deadLettered: row.deadLettered,
          skippedBy: row.skippedBy,
          branch: row.branch,
        };
      }),
    };
  }

  /**
   * Everything about one node in one attempt: input, output, decision with each rule, error,
   * tries and logs. A node of the graph the walk has not reached is `pending` with nothing yet.
   */
  async inspect(
    userId: string,
    runId: string,
    nodeId: string,
    attempt?: number,
  ): Promise<NodeInspection> {
    const run = await this.owned(userId, runId);
    const number = attempt ?? run.attempt;
    const shown = (await this.history.attempts(runId)).find((a) => a.attempt === number);
    if (!shown) throw attemptNotFound();
    const row = await this.history.node(runId, number, nodeId);
    if (!row) {
      const graph = await this.history.graph(run.workflowId, shown.version);
      if (!graph?.nodes[nodeId]) throw nodeNotFound();
      return {
        nodeId,
        attempt: number,
        status: 'pending' satisfies NodeStatus,
        input: null,
        output: null,
        decision: null,
        error: null,
        tries: [],
        deadLettered: false,
        skippedBy: null,
        logs: null,
        startedAt: null,
        finishedAt: null,
        purgedAt: null,
      };
    }
    return {
      nodeId,
      attempt: number,
      status: row.status,
      input: row.input,
      output: row.output,
      decision: row.decision,
      error: row.error,
      tries: row.tries.map((t) => ({
        number: t.try,
        startedAt: t.startedAt.toISOString(),
        durationMs: t.durationMs,
        errorCode: t.errorCode,
        delayMs: t.delayMs,
      })),
      deadLettered: row.deadLettered,
      skippedBy: row.skippedBy,
      logs: row.logs,
      startedAt: iso(row.startedAt),
      finishedAt: iso(row.finishedAt),
      purgedAt: iso(row.purgedAt),
    };
  }

  /** The run if `userId` owns it; another user's run and an unknown one look the same. */
  private async owned(userId: string, runId: string) {
    const run = await this.history.run(runId);
    if (!run || run.userId !== userId) throw runNotFound();
    return run;
  }
}
