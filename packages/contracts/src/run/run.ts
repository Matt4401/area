import { z } from 'zod';
import { nodeId } from '../workflow/graph.js';
import { nodeResult, nodeStatus, payload } from './node-result.js';

export const runStatuses = ['running', 'succeeded', 'failed'] as const;
export const runStatus = z.enum(runStatuses);
export type RunStatus = z.infer<typeof runStatus>;

/** A row of the run list. Kept 90 days, so it holds no payload. */
export const runSummary = z.strictObject({
  id: z.uuid(),
  workflowId: z.uuid(),
  version: z.int().min(1),
  status: runStatus,
  /** The current attempt; a re-run adds one. */
  attempt: z.int().min(1),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  /** Status of every node of the version in the current attempt. */
  nodeStatuses: z.record(nodeId, nodeStatus),
});
export type RunSummary = z.infer<typeof runSummary>;

export const run = runSummary.extend({
  /** The stored trigger payload; null once purged (14 days). */
  trigger: payload.nullable(),
  /** Results of every attempt, one row per node per attempt. */
  nodes: z.array(nodeResult),
});
export type Run = z.infer<typeof run>;
