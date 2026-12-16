import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@area/config';
import {
  evaluateCondition,
  type KeyValues,
  type Decision,
  type Message,
  type RerunRequest,
  type RerunResponse,
  type RunContext,
  substitute,
  type WorkflowGraph,
  type WorkflowNode,
} from '@area/contracts';
import { connectorQueue, deadLetterQueue, enqueue, retryQueue } from '@area/messaging';
import { WorkflowReader } from '#modules/workflow/workflow.reader.ts';
import { type Db, InjectDb } from '@area/db';
import { type Executor, EngineRepository } from './engine.repository.ts';
import { dropRedacted, redact } from './engine.payload.ts';

interface Walk {
  id: string;
  attempt: number;
  userId: string;
  graph: WorkflowGraph;
  /** The attempt records debug lines (#230). */
  debug: boolean;
  /** The transaction of the message being handled: the walk's writes and jobs commit together. */
  tx: Executor;
}

type Failure = { code: string; message: string };

/** A value as a debug line shows it: redacted by key, as JSON, at most 200 characters. */
const shown = (value: unknown): string => {
  const text = JSON.stringify(redact(value)) ?? 'undefined';
  return text.length > 200 ? `${text.slice(0, 199)}…` : text;
};

/** How a condition decided, one line per rule and one for the branch (#230). */
const decisionLines = (decision: Decision): string[] => [
  ...decision.rules.map((rule, i) => {
    const expected = rule.value === undefined ? '' : ` ${shown(rule.value)}`;
    const actual = rule.actual === undefined ? 'missing' : shown(rule.actual);
    const outcome = rule.error ?? (rule.matched ? 'matched' : 'not matched');
    return `rule ${i + 1}: ${rule.key} ${rule.operator}${expected}, actual ${actual}: ${outcome}`;
  }),
  `${decision.join} → branch ${decision.branch ?? 'none'}`,
];

/** How each parameter holding a `{{ }}` reference resolved (#230). */
const substitutionLines = (params: Record<string, unknown>, resolved: Record<string, unknown>) =>
  Object.entries(params)
    .filter(([, template]) => typeof template === 'string' && template.includes('{{'))
    .map(([key, template]) => {
      // Through redact by key first: a parameter named like a secret shows `[redacted]`.
      const value = (redact({ [key]: resolved[key] }) as Record<string, unknown>)[key];
      return `param ${key}: ${String(template)} → ${shown(value)}`;
    });

const unavailable = (what: string) =>
  new ConflictException({
    code: 'run_payload_unavailable',
    message: `The run cannot be replayed: ${what}`,
  });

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
    @InjectDb('engine') private readonly db: Db,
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
    const { id, created } = await this.repository.createRun(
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
    // The event was handled before (the run and its walk commit together): walking again would
    // republish jobs, and under a re-run it would replay the trigger into the new attempt.
    if (!created) return;
    // The run's own version, not the current one: a save may have landed since the run began.
    const row = (await this.repository.getRun(id, tx))!;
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
    if (run.debug) {
      const lines = (result.logs ?? []).map((line) => `connector: ${line}`);
      if (failure) {
        const next = retry
          ? `retry in ${this.delays[result.try - 1]!} ms`
          : failure.retryable
            ? `dead-lettered after ${result.try} tries`
            : 'not retryable';
        lines.push(`try ${result.try} failed with ${failure.code}: ${next}`);
      }
      await this.repository.appendLogs(key, lines, tx);
    }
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
   * Starts a new attempt of a run that ended (ADR-0024, #229), in one transaction with its first
   * jobs. `all` replays the stored trigger payload through every node; `failed` copies the ended
   * results of the nodes that succeeded (or were skipped) and resumes at the failed node, so no
   * succeeded reaction is sent again. Refused when the run is running, when nothing failed, or
   * when the data it needs was purged or truncated: it never runs with data it does not have.
   */
  async rerun(userId: string, runId: string, request: RerunRequest): Promise<RerunResponse> {
    if (request.mode === 'failed' && request.useCurrentVersion)
      throw new UnprocessableEntityException({
        code: 'rerun_option_not_allowed',
        message:
          'useCurrentVersion is only allowed with mode all: re-run failed resumes the version that failed',
      });
    return this.db.transaction(async (tx) => {
      const run = await this.repository.lockRun(runId, tx);
      if (!run || run.userId !== userId)
        throw new NotFoundException({ code: 'not_found', message: 'No such run' });
      if (run.status === 'running')
        throw new ConflictException({
          code: 'run_running',
          message: 'The run is still running: wait until it ends',
        });
      const previous = (await this.repository.currentAttempt(run.id, run.attempt, tx))!;
      const results = await this.repository.attemptResults(run.id, run.attempt, tx);
      const attempt = run.attempt + 1;
      const base = { runId: run.id, workflowId: run.workflowId, attempt, debug: request.debug };

      if (request.mode === 'all') {
        if (run.purgedAt || !run.trigger) throw unavailable('the trigger payload was purged');
        if (run.trigger.truncated) throw unavailable('the trigger payload was too large to store');
        // The original version unless asked otherwise, even after a re-run on the current one.
        const target = request.useCurrentVersion
          ? await this.runnableVersion(run.workflowId, userId)
          : {
              version: run.version,
              graph: await this.versionGraph(run.workflowId, run.version, tx),
            };
        const graph = target.graph;
        await this.repository.startAttempt(
          { ...base, mode: 'all', version: target.version, graph },
          tx,
        );
        // The stored copy, without the keys redaction replaced: a node using one fails with
        // `missing_key` rather than sending `[redacted]` to a third party.
        const data = dropRedacted(run.trigger.value) as RunContext['trigger'];
        const now = new Date();
        await this.repository.writeNodeResult(
          {
            runId: run.id,
            attempt,
            nodeId: 'trigger',
            status: 'succeeded',
            output: data,
            startedAt: now,
            finishedAt: now,
          },
          tx,
        );
        const walk = { id: run.id, attempt, userId: run.userId, graph, debug: request.debug, tx };
        await this.walk(walk, successors(graph.nodes.trigger!)[0] ?? null, { trigger: data });
        return { runId: run.id, attempt };
      }

      const failed = results.find((row) => row.status === 'failed');
      if (run.status !== 'failed' || !failed)
        throw new ConflictException({
          code: 'run_nothing_failed',
          message: 'No node failed in the last attempt: re-run all instead',
        });
      const reused = results.filter(
        (row) => row.status === 'succeeded' || row.status === 'skipped',
      );
      for (const row of reused) {
        if (row.status !== 'succeeded') continue;
        // purgedAt, not a null output: a purged output is null too (#300).
        if (row.purgedAt) throw unavailable(`the output of ${row.nodeId} was purged`);
        if (row.output?.truncated)
          throw unavailable(`the output of ${row.nodeId} was too large to store`);
      }
      const graph = await this.versionGraph(run.workflowId, previous.version, tx);
      await this.repository.startAttempt(
        { ...base, mode: 'failed', version: previous.version, graph },
        tx,
      );
      for (const row of reused) await this.repository.copyResult(row, attempt, tx);
      const walk = { id: run.id, attempt, userId: run.userId, graph, debug: request.debug, tx };
      await this.walk(walk, failed.nodeId, await this.context(walk));
      return { runId: run.id, attempt };
    });
  }

  /** The workflow's current version, if it is the user's and valid. */
  private async runnableVersion(workflowId: string, userId: string) {
    const current = await this.workflows.current(workflowId);
    if (!current || current.userId !== userId || current.status !== 'valid')
      throw new UnprocessableEntityException({
        code: 'workflow_not_runnable',
        message: 'The workflow was deleted or its current version is a draft',
      });
    return current;
  }

  private async versionGraph(workflowId: string, version: number, tx: Executor) {
    return (await this.repository.graphOf(workflowId, version, tx))!;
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
        const logs = run.debug ? decisionLines(result.decision) : undefined;
        await this.fail(run, nodeId, node, { code: error.code, message }, result.decision, logs);
        return 'failed' as const;
      }
      await this.repository.writeNodeResult(
        {
          ...base,
          status: 'succeeded',
          decision: result.decision,
          logs: run.debug ? decisionLines(result.decision) : undefined,
          finishedAt: new Date(),
        },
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
      const logs = run.debug ? [`substitution failed: ${message}`] : undefined;
      await this.fail(run, nodeId, node, { code: error.code, message }, undefined, logs);
      return 'failed' as const;
    }
    const logs = run.debug
      ? [
          ...substitutionLines(node.params, input.value as Record<string, unknown>),
          `job sent to ${workQueue(node.ref)}, try 1`,
        ]
      : undefined;
    await this.repository.writeNodeResult(
      { ...base, status: 'running', input: input.value, logs },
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
        // Only on a debug attempt, so a normal job message stays as it was.
        ...(run.debug ? { debug: true } : {}),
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
    logs?: string[],
  ) {
    const finishedAt = new Date();
    await this.repository.writeNodeResult(
      {
        runId: run.id,
        attempt: run.attempt,
        nodeId,
        status: 'failed',
        decision,
        logs,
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
