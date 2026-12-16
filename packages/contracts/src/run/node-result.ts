import { z } from 'zod';
import { nodeId, ruleBase } from '../workflow/graph.js';
import { jobError } from '../messages/flows.js';

/** Run model (ADR-0024). Optional or nullable fields are the ones retention can purge. */

export const nodeStatuses = [
  'pending',
  'running',
  'succeeded',
  'failed',
  'skipped',
  'canceled',
] as const;
export const nodeStatus = z.enum(nodeStatuses);
export type NodeStatus = z.infer<typeof nodeStatus>;

/** Codes the engine itself raises; connectors may add their own, so `error.code` is not an enum. */
export const knownErrorCodes = ['timeout', 'missing_key', 'type_mismatch'] as const;

/**
 * A stored payload. Above 64 KB only the size is kept and `value` is left out;
 * the live run still passes the whole value between nodes.
 */
export const payload = z
  .strictObject({
    value: z.json().optional(),
    truncated: z.boolean(),
    sizeBytes: z.int().min(0),
  })
  .refine((p) => p.truncated === (p.value === undefined), {
    message: 'value is present exactly when the payload is not truncated',
  });
export type Payload = z.infer<typeof payload>;

/** What a condition node decided: each rule with the value it saw, and the branch taken. */
export const decision = z.strictObject({
  join: z.enum(['AND', 'OR']),
  rules: z.array(
    ruleBase.extend({
      /** The expected value once references are resolved; absent for unary operators. */
      value: z.json().optional(),
      /** Absent when the key did not resolve. */
      actual: z.json().optional(),
      matched: z.boolean(),
      /** Set when the rule could not be evaluated; `matched` is then false. */
      error: z.enum(['missing_key', 'type_mismatch']).optional(),
    }),
  ),
  /** Null when a rule failed: no branch was taken. */
  branch: z.enum(['then', 'else']).nullable(),
});
export type Decision = z.infer<typeof decision>;

/** One try of a job: the engine records one per result message. */
export const tryRecord = z.strictObject({
  number: z.int().min(1),
  startedAt: z.iso.datetime(),
  durationMs: z.int().min(0),
  errorCode: jobError.shape.code.nullable(),
  /** Backoff before the next try; null on the last one. */
  delayMs: z.int().min(0).nullable(),
});
export type Try = z.infer<typeof tryRecord>;

export const nodeResult = z.strictObject({
  nodeId,
  attempt: z.int().min(1),
  status: nodeStatus,
  input: payload.nullable(),
  output: payload.nullable(),
  decision: decision.nullable(),
  error: jobError.nullable(),
  tries: z.array(tryRecord),
  deadLettered: z.boolean(),
  /** The condition (`skipped`) or the failed node (`canceled`) that kept this node from running. */
  skippedBy: nodeId.nullable(),
  logs: z.array(z.string()).nullable(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
  /**
   * When retention nulled `input`, `output` and `logs` (ADR-0024). Null while they are kept, so a
   * null payload with a null `purgedAt` was never stored, and one with a date was purged.
   */
  purgedAt: z.iso.datetime().nullable(),
});
export type NodeResult = z.infer<typeof nodeResult>;
