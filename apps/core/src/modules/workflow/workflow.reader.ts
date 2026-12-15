import { Injectable } from '@nestjs/common';
import type { WorkflowGraph } from '@area/contracts';
import { WorkflowRepository } from './workflow.repository.ts';

/** What a trigger id resolves to: the workflow it starts. */
export interface TriggeredWorkflow {
  readonly workflowId: string;
  readonly userId: string;
  readonly enabled: boolean;
  readonly version: number;
  readonly graph: WorkflowGraph;
}

/**
 * The trigger id of a workflow's trigger node. MVP rule: a workflow has exactly one trigger, so
 * its trigger id is the workflow id. The scheduler issues ids with this function and the engine
 * resolves them with `WorkflowReader.trigger`, so both follow one rule. A registry filled on
 * enable replaces it once a workflow can hold several triggers (ADR-0025, #288).
 */
export const triggerIdOf = (workflowId: string): string => workflowId;

/**
 * Read-only view of workflows for other modules of core, e.g. the engine starting a run
 * (ADR-0024). The only thing `workflow` exports.
 */
@Injectable()
export class WorkflowReader {
  constructor(private readonly repository: WorkflowRepository) {}

  /**
   * The live workflow a trigger id starts: its owner, `enabled` flag, version and graph, read
   * together so they always match. Undefined for an unknown id or a deleted workflow. The engine
   * records the version on the run; only the current one is available, old graphs live in the
   * engine's `workflow_versions`.
   */
  async trigger(triggerId: string): Promise<TriggeredWorkflow | undefined> {
    // Inverse of triggerIdOf: the trigger id is the workflow id at the MVP.
    const row = await this.repository.current(triggerId);
    return (
      row && {
        workflowId: row.id,
        userId: row.userId,
        enabled: row.enabled,
        version: row.version,
        graph: row.graph,
      }
    );
  }
}
