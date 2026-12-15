import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@area/config';
import {
  evaluateCondition,
  type KeyValues,
  type Message,
  type RunContext,
  substitute,
  type WorkflowGraph,
  type WorkflowNode,
} from '@area/contracts';
import { connectorQueue, deadLetterQueue, enqueue, retryQueue } from '@area/messaging';
import { WorkflowReader } from '#modules/workflow/workflow.reader.ts';
import { type Executor, EngineRepository } from './engine.repository.ts';
import { dropRedacted } from './engine.payload.ts';

interface Walk {
  id: string;
  attempt: number;
  userId: string;
  graph: WorkflowGraph;
  /** The transaction of the message being handled: the walk's writes and jobs commit together. */
  tx: Executor;
}

type Failure = { code: string; message: string };

/** Starts a run from a detected event and walks the graph (ADR-0024). */
@Injectable()
export class EngineService {
  private readonly logger = new Logger('Engine');

  /** One delay per retry: a job gets `delays.length + 1` tries. */
  private readonly delays: number[];

  constructor(
    private readonly workflows: WorkflowReader,
    private readonly repository: EngineRepository,
    config: ConfigService,
  ) {
    this.delays = config.getOrThrow<number[]>('BROKER_RETRY_DELAYS_MS');
  }

  /**
   * Safe to run again for the same event: the run is created once, a node that already ended is
   * never rewritten, and a run that already ended is left alone.
   */
  async onEventDetected(
    { triggerId, eventKey, data }: Message<'event.detected.v1'>['payload'],
    tx: Executor,
  ) {
    // One rule for scheduler and engine: WorkflowReader resolves the trigger id (#288).
    const workflow = await this.workflows.trigger(triggerId);
    if (!workflow?.enabled) {
      this.logger.warn(`event ${eventKey} ignored: trigger ${triggerId} is unknown or disabled`);
      return;
    }
    const { id } = await this.repository.createRun(
      {
        workflowId: workflow.workflowId,
        version: workflow.version,
        userId: workflow.userId,
        graph: workflow.graph,
        eventKey,
        trigger: data,
      },
      tx,
    );
    // The run's own version, not the current one: a save may have landed since the run began.
    const row = (await this.repository.getRun(id, tx))!;
    if (row.status !== 'running') return;
    const run = { ...row, tx };
    const now = new Date();
    await this.repository.writeNodeResult(
      {
        runId: run.id,
        attempt: run.attempt,
        nodeId: 'trigger',
        status: 'succeeded',
        output: data,
        startedAt: now,
        finishedAt: now,
      },
      tx,
    );
    await this.walk(run, successors(run.graph.nodes.trigger!)[0] ?? null, { trigger: data });
  }

  /**
   * Records one try of a reaction job and acts on it: continue the walk, retry, or fail the node.
   * A result that no longer matches the run (older attempt, finished run or node, a try already
   * recorded or out of order) changes nothing.
   */
  async onJobResult(result: Message<'job.result.v1'>['payload'], tx: Executor): Promise<void> {
    const row = await this.repository.getRun(result.runId, tx);
    const node = row?.graph.nodes[result.nodeId];
    const state = row && (await this.repository.getNode(row.id, row.attempt, result.nodeId, tx));
    if (
      !row ||
      node?.kind !== 'reaction' ||
      row.status !== 'running' ||
      row.attempt !== result.attempt ||
      state?.status !== 'running' ||
      state.tries + 1 !== result.try
    ) {
      this.logger.warn(`job result ignored: ${result.runId} ${result.nodeId} try ${result.try}`);
      return;
    }
    const run = { ...row, tx };
    const failure = result.status === 'failed' ? result.error : undefined;
    const exhausted = result.try > this.delays.length;
    const retry = failure?.retryable && !exhausted;
    const recorded = await this.repository.writeTry(
      {
        runId: run.id,
        attempt: run.attempt,
        nodeId: result.nodeId,
        try: result.try,
        startedAt: new Date(result.startedAt),
        durationMs: result.durationMs,
        errorCode: failure?.code ?? null,
        delayMs: retry ? this.delays[result.try - 1]! : null,
      },
      tx,
    );
    if (!recorded) return; // a concurrent delivery of this try won

    const key = { runId: run.id, attempt: run.attempt, nodeId: result.nodeId };
    if (result.status === 'succeeded') {
      await this.repository.endNode({ ...key, status: 'succeeded', output: result.data }, tx);
      const context = await this.context(run);
      return this.walk(run, successors(node)[0] ?? null, context);
    }
    // A permanent error is not retried and not dead-lettered; an exhausted one is both.
    const deadLettered = failure!.retryable;
    if (failure!.retryable) {
      const job = await this.repository.findJob({ ...key, try: result.try }, tx);
      if (!job) throw new Error(`no reaction job for ${run.id} ${result.nodeId} try ${result.try}`);
      // The retry queue's TTL is the backoff; it dead-letters back to the connector's queue.
      const work = workQueue(job.payload.reaction);
      const queue = retry ? retryQueue(work, result.try) : deadLetterQueue(work);
      await enqueue(tx, queue, nextTry(job, result.try + (retry ? 1 : 0)));
      if (retry) return;
    }
    await this.repository.endNode({ ...key, status: 'failed', error: failure, deadLettered }, tx);
    for (const next of successors(node))
      await this.markBranch(run, next, 'canceled', result.nodeId);
    await this.repository.finishRun(run.id, run.attempt, 'failed', tx);
  }

  /**
   * The values nodes can read, from the stored copies of the attempt's outputs. A redacted key or
   * an oversize value is lost there, so a node using it fails with `missing_key` rather than
   * sending `[redacted]` to a third party (ADR-0024).
   */
  private async context(run: Walk): Promise<RunContext> {
    const stored = await this.repository.outputs(run.id, run.attempt, run.tx);
    return Object.fromEntries(
      Object.entries(stored).flatMap(([id, out]) =>
        out.truncated ? [] : [[id, dropRedacted(out.value)]],
      ),
    ) as RunContext;
  }

  /** Runs nodes from `cursor` until a reaction is in flight, a node fails or the graph ends. */
  private async walk(run: Walk, from: string | null, context: RunContext): Promise<void> {
    let cursor = from;
    while (cursor) {
      const node = run.graph.nodes[cursor]!;
      const step = await this.step(run, cursor, node, context);
      if (step === 'stop') return; // a reaction is in flight; its result resumes the walk
      if (step === 'failed')
        return this.repository.finishRun(run.id, run.attempt, 'failed', run.tx);
      cursor = step.next;
    }
    await this.repository.finishRun(run.id, run.attempt, 'succeeded', run.tx);
  }

  private async step(run: Walk, nodeId: string, node: WorkflowNode, context: RunContext) {
    const base = { runId: run.id, attempt: run.attempt, nodeId, startedAt: new Date() };
    if (node.kind === 'trigger') throw new Error(`${nodeId} is a trigger inside the chain`);

    if (node.kind === 'condition') {
      const result = evaluateCondition(node.params, context);
      if (!result.ok) {
        const { error } = result;
        const message =
          error.code === 'missing_key'
            ? `missing: ${error.missing.map((m) => `${m.node}.${m.key}`).join(', ')}`
            : `incompatible types in rules ${error.rules.join(', ')}`;
        await this.fail(run, nodeId, node, { code: error.code, message }, result.decision);
        return 'failed' as const;
      }
      await this.repository.writeNodeResult(
        { ...base, status: 'succeeded', decision: result.decision, finishedAt: new Date() },
        run.tx,
      );
      const untaken = result.branch === 'then' ? node.else : node.then;
      await this.markBranch(run, untaken, 'skipped', nodeId);
      return { next: result.branch === 'then' ? node.then : node.else };
    }

    const input = substitute(node.params, context);
    if (!input.ok) {
      const { error } = input;
      const message =
        error.code === 'missing_key'
          ? `missing: ${error.missing.map((m) => `${m.node}.${m.key}`).join(', ')}`
          : `invalid reference ${error.reference}`;
      await this.fail(run, nodeId, node, { code: error.code, message });
      return 'failed' as const;
    }
    await this.repository.writeNodeResult(
      { ...base, status: 'running', input: input.value },
      run.tx,
    );
    // Same transaction as the `running` row: the job is published if and only if the row exists.
    await enqueue(run.tx, workQueue(node.ref), {
      id: crypto.randomUUID(),
      type: 'reaction.job',
      version: 1,
      occurredAt: new Date().toISOString(),
      payload: {
        runId: run.id,
        attempt: run.attempt,
        try: 1,
        nodeId,
        userId: run.userId,
        reaction: node.ref,
        params: input.value as KeyValues,
      },
    });
    return 'stop' as const;
  }

  /** The node fails at once (no retry) and every node after it never runs. */
  private async fail(
    run: Walk,
    nodeId: string,
    node: WorkflowNode,
    failure: Failure,
    decision?: Parameters<EngineRepository['writeNodeResult']>[0]['decision'],
  ) {
    const finishedAt = new Date();
    await this.repository.writeNodeResult(
      {
        runId: run.id,
        attempt: run.attempt,
        nodeId,
        status: 'failed',
        decision,
        error: { ...failure, retryable: false },
        startedAt: finishedAt,
        finishedAt,
      },
      run.tx,
    );
    for (const next of successors(node)) await this.markBranch(run, next, 'canceled', nodeId);
  }

  /** Writes `status` for the node and everything after it; the graph never merges, so it is a tree. */
  private async markBranch(
    run: Walk,
    from: string | null,
    status: 'skipped' | 'canceled',
    by: string,
  ) {
    const pending = from ? [from] : [];
    for (let id = pending.pop(); id; id = pending.pop()) {
      await this.repository.writeNodeResult(
        { runId: run.id, attempt: run.attempt, nodeId: id, status, skippedBy: by },
        run.tx,
      );
      pending.push(...successors(run.graph.nodes[id]!));
    }
  }
}

const successors = (node: WorkflowNode): string[] =>
  (node.kind === 'condition' ? [node.then, node.else] : [node.next]).filter(
    (id): id is string => id !== null,
  );

/** The same job for another try: a new message id, since consumers dedupe on it. */
const nextTry = (
  job: Message<'reaction.job.v1'>,
  tryNumber: number,
): Message<'reaction.job.v1'> => ({
  ...job,
  id: crypto.randomUUID(),
  occurredAt: new Date().toISOString(),
  payload: { ...job.payload, try: tryNumber },
});

/** The work queue of the connector that owns a reaction (`discord.send_message` → `connector.discord`). */
const workQueue = (reaction: string) => connectorQueue(reaction.split('.')[0]!);
