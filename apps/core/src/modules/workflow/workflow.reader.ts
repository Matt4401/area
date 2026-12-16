import { Injectable } from '@nestjs/common';
import type { KeyValues, WorkflowGraph } from '@area/contracts';
import { WorkflowRepository } from './workflow.repository.ts';

/** What a trigger id resolves to: the workflow it starts. */
export interface TriggeredWorkflow {
  readonly workflowId: string;
  readonly userId: string;
  readonly enabled: boolean;
  readonly version: number;
  readonly graph: WorkflowGraph;
}

/** A workflow's current version, for a re-run with `useCurrentVersion` (#229). */
export interface CurrentWorkflow {
  readonly userId: string;
  /** Only a `valid` version can run. */
  readonly status: 'draft' | 'valid';
  readonly version: number;
  readonly graph: WorkflowGraph;
}

/** An enabled trigger, as the scheduler polls it. */
export interface EnabledTrigger {
  readonly triggerId: string;
  readonly workflowId: string;
  readonly userId: string;
  /** The Action, e.g. `github.issue_opened`. */
  readonly action: string;
  readonly params: KeyValues;
  /** When this trigger started being polled; nothing older fires (ADR-0025). */
  readonly enabledAt: Date;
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

  /**
   * Whether `workflowId` is a live workflow of `userId`. The run history API checks it before
   * listing runs, so another user's workflow and a deleted one look the same: not found.
   */
  async owns(userId: string, workflowId: string): Promise<boolean> {
    return (await this.repository.byId(userId, workflowId)) !== undefined;
  }

  /** The live workflow's current version and graph; undefined once deleted. */
  async current(workflowId: string): Promise<CurrentWorkflow | undefined> {
    const row = await this.repository.current(workflowId);
    return (
      row && { userId: row.userId, status: row.status, version: row.version, graph: row.graph }
    );
  }

  /** Every trigger of a live enabled workflow, for the scheduler's sweep (ADR-0025). */
  async enabledTriggers(): Promise<EnabledTrigger[]> {
    return (await this.repository.enabled()).flatMap((row) => {
      const trigger = row.graph.nodes.trigger;
      // An enabled workflow validated, so it has a trigger with an Action: guard all the same.
      if (!trigger?.ref || !row.enabledAt) return [];
      return [
        {
          triggerId: triggerIdOf(row.id),
          workflowId: row.id,
          userId: row.userId,
          action: trigger.ref,
          params: trigger.params as KeyValues,
          enabledAt: row.enabledAt,
        },
      ];
    });
  }
}
