import { z } from 'zod';
import { workflowGraph } from '../workflow/graph.js';

/** Bodies and responses of `/api/workflows` (ADR-0022). */

/** Most nodes a graph may have: a trust boundary, far above any real workflow. */
export const MAX_GRAPH_NODES = 100;
/** Most live workflows a user may have. */
export const MAX_WORKFLOWS_PER_USER = 100;

export const workflowStatus = z.enum(['draft', 'valid']);

/** Every code the three validators and the enable check can report; clients map each to a message. */
export const workflowErrorCodes = [
  // validateStructure
  'missing_trigger',
  'trigger_kind',
  'extra_trigger',
  'trigger_target',
  'dangling_pointer',
  'merge',
  'cycle',
  'orphan',
  'second_condition',
  'next_node_id',
  // validateReferences
  'invalid_reference',
  'unknown_function',
  'unknown_node',
  'not_earlier',
  'condition_source',
  'unknown_ref',
  'unknown_key',
  // validateCatalogue
  'wrong_kind',
  'missing_param',
  'unknown_param',
  'invalid_value',
  // enabling
  'service_unavailable',
] as const;

/** One reason a workflow is a draft or cannot be enabled. */
export const workflowError = z.object({
  code: z.enum(workflowErrorCodes),
  nodeId: z.string().optional().describe('The node to highlight; absent for a whole-graph error'),
  param: z.string().optional().describe('The parameter that failed, for a catalogue error'),
  reference: z.string().optional().describe('The `{{ }}` reference that failed, without braces'),
  message: z.string().describe('English, for developers: clients show their own text per `code`'),
});
export type WorkflowError = z.infer<typeof workflowError>;

export const workflowName = z.string().trim().min(1).max(100);

const graph = workflowGraph.refine((g) => Object.keys(g.nodes).length <= MAX_GRAPH_NODES, {
  message: `A graph has at most ${MAX_GRAPH_NODES} nodes`,
});

/**
 * Where the Builder draws each node, by node id (#246). Kept apart from `graph`:
 * the validators and the engine never read it, and moving a node changes no
 * rule of ADR-0022. Positions of ids that are not nodes of the graph are dropped
 * on save.
 */
export const workflowLayout = z
  .record(z.string().max(64), z.strictObject({ x: z.number().finite(), y: z.number().finite() }))
  .refine((layout) => Object.keys(layout).length <= MAX_GRAPH_NODES, {
    message: `A layout has at most ${MAX_GRAPH_NODES} positions`,
  });
export type WorkflowLayout = z.infer<typeof workflowLayout>;

export const createWorkflowRequest = z.strictObject({
  name: workflowName,
  graph,
  layout: workflowLayout.optional().describe('Node positions on the canvas; absent: none'),
});
export type CreateWorkflowRequest = z.infer<typeof createWorkflowRequest>;

export const replaceWorkflowRequest = createWorkflowRequest.extend({
  version: z.int().min(1).describe('The `version` the client read: a stale one answers 409'),
});
export type ReplaceWorkflowRequest = z.infer<typeof replaceWorkflowRequest>;

export const setWorkflowEnabledRequest = z.strictObject({ enabled: z.boolean() });
export type SetWorkflowEnabledRequest = z.infer<typeof setWorkflowEnabledRequest>;

/** A row of the list: no graph. */
export const workflowSummary = z.object({
  id: z.uuid(),
  name: z.string(),
  status: workflowStatus,
  enabled: z.boolean(),
  version: z.int(),
  updatedAt: z.iso.datetime(),
});
export type WorkflowSummary = z.infer<typeof workflowSummary>;

export const workflowResponse = workflowSummary.extend({
  graph: workflowGraph,
  layout: workflowLayout.describe('Node positions on the canvas; empty when none were saved'),
  createdAt: z.iso.datetime(),
  errors: z.array(workflowError).describe('Why the workflow is a draft; empty when valid'),
});
export type WorkflowResponse = z.infer<typeof workflowResponse>;
