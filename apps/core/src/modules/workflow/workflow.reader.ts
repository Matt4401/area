import { Injectable } from '@nestjs/common';
import type { WorkflowGraph } from '@area/contracts';
import { WorkflowRepository } from './workflow.repository.ts';

/**
 * Read-only view of workflows for other modules of core, e.g. the engine starting a run
 * (ADR-0024). The only thing `workflow` exports.
 */
@Injectable()
export class WorkflowReader {
  constructor(private readonly repository: WorkflowRepository) {}

  /**
   * A live workflow's owner, `enabled` flag, version and graph, read together so they always match. The engine
   * records the version on the run; only the current one is available, old graphs live in the
   * engine's `workflow_versions`.
   */
  async current(
    workflowId: string,
  ): Promise<
    { userId: string; enabled: boolean; version: number; graph: WorkflowGraph } | undefined
  > {
    const row = await this.repository.current(workflowId);
    return (
      row && { userId: row.userId, enabled: row.enabled, version: row.version, graph: row.graph }
    );
  }
}
