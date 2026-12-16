import { z } from 'zod';
import { jobError } from '../messages/flows.js';
import { nodeId, workflowGraph } from '../workflow/graph.js';
import { decision, nodeResult, nodeStatus } from '../run/node-result.js';
import { attemptMode, runStatus } from '../run/run.js';

/** Bodies and responses of the run history API (ADR-0024, epic #225). */

export const RUN_PAGE_SIZE = 20;
export const MAX_RUN_PAGE_SIZE = 100;

const at = z.iso.datetime();
const attempt = z.int().min(1);

/** `GET /api/workflows/{id}/runs`: newest first, one page at a time. */
export const listRunsQuery = z.strictObject({
  cursor: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe('`nextCursor` of the previous page; absent for the first page'),
  limit: z.coerce.number().int().min(1).max(MAX_RUN_PAGE_SIZE).default(RUN_PAGE_SIZE),
  status: runStatus.optional().describe('Only runs with this status'),
});
export type ListRunsQuery = z.infer<typeof listRunsQuery>;

/** A row of the run list: what a user scans to see whether a workflow works. No payload. */
export const runSummary = z.strictObject({
  id: z.uuid(),
  workflowId: z.uuid(),
  /** The workflow version the run started on. */
  version: z.int().min(1),
  status: runStatus,
  /** The current attempt; a re-run adds one. */
  attempt,
  trigger: z.strictObject({
    /** The Action that fired, e.g. `github.issue_opened`. */
    action: z.string(),
    /** The event's key in the service, e.g. an issue id. */
    eventKey: z.string(),
  }),
  startedAt: at,
  finishedAt: at.nullable(),
  /** Code of the error that failed the current attempt; null unless it failed. */
  errorCode: jobError.shape.code.nullable(),
});
export type RunSummary = z.infer<typeof runSummary>;

export const runPage = z.strictObject({
  items: z.array(runSummary),
  /** Pass as `cursor` for the next page; null on the last one. Stable while new runs arrive. */
  nextCursor: z.string().nullable(),
});
export type RunPage = z.infer<typeof runPage>;

/** One attempt of a run. Earlier attempts stay readable after a re-run. */
export const attemptSummary = z.strictObject({
  attempt,
  mode: attemptMode,
  /** The workflow version this attempt ran: the run's, or the current one with `useCurrentVersion`. */
  version: z.int().min(1),
  status: runStatus,
  /** The attempt records verbose, token-free logs in each node's `logs`. */
  debug: z.boolean(),
  startedAt: at,
  finishedAt: at.nullable(),
});
export type AttemptSummary = z.infer<typeof attemptSummary>;

/** What the canvas needs to colour one node: no payload, no logs. */
export const runNode = z.strictObject({
  nodeId,
  /** `pending` for a node the walk has not reached yet. */
  status: nodeStatus,
  startedAt: at.nullable(),
  finishedAt: at.nullable(),
  error: jobError.nullable(),
  /** Tries recorded so far; more than 1 means the node was retried. */
  tries: z.int().min(0),
  deadLettered: z.boolean(),
  /** The condition (`skipped`) or the failed node (`canceled`) that kept this node from running. */
  skippedBy: nodeId.nullable(),
  /** For a condition: the branch taken, or null when a rule failed or it has not run. */
  branch: decision.shape.branch,
});
export type RunNode = z.infer<typeof runNode>;

/** `GET /api/runs/{id}`: the run, its attempts, and every node of one attempt. */
export const runDetail = runSummary.extend({
  /** When retention nulled the stored trigger payload; null while it is kept. */
  purgedAt: at.nullable(),
  /** Oldest first. */
  attempts: z.array(attemptSummary).min(1),
  /** The attempt `graph` and `nodes` describe: the one asked for, else the current one. */
  shownAttempt: attempt,
  /** The graph that attempt ran, read from the stored version, so the canvas matches the run. */
  graph: workflowGraph,
  /** Every node of `graph`, in the graph's order, including `pending` and `skipped` ones. */
  nodes: z.array(runNode),
});
export type RunDetail = z.infer<typeof runDetail>;

/** `?attempt=` on the run detail and the node inspector; absent: the current attempt. */
export const attemptQuery = z.strictObject({
  attempt: z.coerce.number().int().min(1).optional(),
});
export type AttemptQuery = z.infer<typeof attemptQuery>;

/**
 * `GET /api/runs/{id}/nodes/{nodeId}`: everything about one node in one attempt. A purged
 * payload is null with `purgedAt` set; a truncated one keeps only its size.
 */
export const nodeInspection = nodeResult;
export type NodeInspection = z.infer<typeof nodeInspection>;

export const rerunModes = ['all', 'failed'] as const;

/** `POST /api/runs/{id}/rerun`: a new attempt of the run. */
export const rerunRequest = z.strictObject({
  mode: z
    .enum(rerunModes)
    .describe(
      '`all` replays the trigger payload through every node; `failed` resumes at the failed node and reuses the outputs of the nodes that succeeded',
    ),
  useCurrentVersion: z
    .boolean()
    .default(false)
    .describe('Run the latest valid version instead of the original; only with `mode: all`'),
  debug: z.boolean().default(false).describe('Record verbose, token-free logs for this attempt'),
});
export type RerunRequest = z.infer<typeof rerunRequest>;

/** The attempt the re-run started. Poll `GET /api/runs/{id}` until it ends. */
export const rerunResponse = z.strictObject({
  runId: z.uuid(),
  attempt,
});
export type RerunResponse = z.infer<typeof rerunResponse>;
