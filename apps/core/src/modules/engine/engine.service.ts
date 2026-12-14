import { Injectable, Logger } from '@nestjs/common';
import {
  evaluateCondition,
  type KeyValues,
  type Message,
  type RunContext,
  substitute,
  type WorkflowGraph,
  type WorkflowNode,
} from '@area/contracts';
import { WorkflowReader } from '#modules/workflow/workflow.reader.ts';
import { EngineRepository } from './engine.repository.ts';
import { ReactionDispatch } from './reaction-dispatch.port.ts';

interface Walk {
  id: string;
  attempt: number;
  userId: string;
  graph: WorkflowGraph;
}

type Failure = { code: string; message: string };

/** Starts a run from a detected event and walks the graph (ADR-0024). */
@Injectable()
export class EngineService {
  private readonly logger = new Logger('Engine');

  constructor(
    private readonly workflows: WorkflowReader,
    private readonly repository: EngineRepository,
    private readonly dispatcher: ReactionDispatch,
  ) {}

  /**
   * Safe to run again for the same event: the run is created once, a node that already ended is
   * never rewritten, and a run that already ended is left alone.
   */
  async onEventDetected({ triggerId, eventKey, data }: Message<'event.detected.v1'>['payload']) {
    // MVP: a workflow has one trigger, so the trigger id is the workflow id (#288).
    const workflow = await this.workflows.current(triggerId);
    if (!workflow?.enabled) {
      this.logger.warn(`event ${eventKey} ignored: workflow ${triggerId} is missing or disabled`);
      return;
    }
    const { id } = await this.repository.createRun({
      workflowId: triggerId,
      version: workflow.version,
      userId: workflow.userId,
      graph: workflow.graph,
      eventKey,
      trigger: data,
    });
    // The run's own version, not the current one: a save may have landed since the run began.
    const run = (await this.repository.getRun(id))!;
    if (run.status !== 'running') return;
    await this.walk(run, data);
  }

  private async walk(run: Walk, data: KeyValues): Promise<void> {
    const { graph } = run;
    const now = new Date();
    await this.repository.writeNodeResult({
      runId: run.id,
      attempt: run.attempt,
      nodeId: 'trigger',
      status: 'succeeded',
      output: data,
      startedAt: now,
      finishedAt: now,
    });
    const context: RunContext = { trigger: data };
    let cursor = successors(graph.nodes.trigger!)[0] ?? null;
    while (cursor) {
      const node = graph.nodes[cursor]!;
      const step = await this.step(run, cursor, node, context);
      if (step === 'stop') return; // a reaction is in flight; its result resumes the walk
      if (step === 'failed') return this.repository.finishRun(run.id, run.attempt, 'failed');
      cursor = step.next;
    }
    await this.repository.finishRun(run.id, run.attempt, 'succeeded');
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
      await this.repository.writeNodeResult({
        ...base,
        status: 'succeeded',
        decision: result.decision,
        finishedAt: new Date(),
      });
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
    await this.repository.writeNodeResult({ ...base, status: 'running', input: input.value });
    await this.dispatcher.dispatch({
      runId: run.id,
      attempt: run.attempt,
      nodeId,
      userId: run.userId,
      reaction: node.ref,
      params: input.value as KeyValues,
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
    await this.repository.writeNodeResult({
      runId: run.id,
      attempt: run.attempt,
      nodeId,
      status: 'failed',
      decision,
      error: { ...failure, retryable: false },
      startedAt: finishedAt,
      finishedAt,
    });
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
      await this.repository.writeNodeResult({
        runId: run.id,
        attempt: run.attempt,
        nodeId: id,
        status,
        skippedBy: by,
      });
      pending.push(...successors(run.graph.nodes[id]!));
    }
  }
}

const successors = (node: WorkflowNode): string[] =>
  (node.kind === 'condition' ? [node.then, node.else] : [node.next]).filter(
    (id): id is string => id !== null,
  );
