import { z } from 'zod';

/** Workflow graph (ADR-0022). Parsing checks shape only; structural rules live in the validators. */

/** `trigger` for the trigger, `node_<n>` for every other node. */
export const nodeId = z.string().regex(/^(trigger|node_\d+)$/);

/** Id of the successor, or null when the workflow ends there. */
const pointer = nodeId.nullable();

const params = z.record(z.string(), z.json());

export const ruleOperators = [
  'eq',
  'neq',
  'contains',
  'starts_with',
  'gt',
  'gte',
  'lt',
  'lte',
  'is_null',
  'not_null',
  'empty',
  'not_empty',
] as const;

/** Operators that take no `value`. */
export const unaryOperators: readonly (typeof ruleOperators)[number][] = [
  'is_null',
  'not_null',
  'empty',
  'not_empty',
];

export const ruleBase = z.strictObject({
  /** Reference path without braces, e.g. `trigger.title`. */
  key: z.string().min(1),
  operator: z.enum(ruleOperators),
  /** Required by every operator but `is_null`, `not_null`, `empty` and `not_empty`, which refuse it. */
  value: z.union([z.string(), z.number(), z.boolean()]).optional(),
});

export const rule = ruleBase.refine(
  (r) => unaryOperators.includes(r.operator) === (r.value === undefined),
  {
    message:
      'value is required, except for is_null, not_null, empty and not_empty, which refuse it',
    path: ['value'],
  },
);
export type Rule = z.infer<typeof rule>;

const trigger = z.strictObject({
  kind: z.literal('trigger'),
  /** Catalogue node id, `<service>.<name>`. */
  ref: z.string().min(1),
  params,
  next: pointer,
});

const reaction = z.strictObject({
  kind: z.literal('reaction'),
  ref: z.string().min(1),
  params,
  next: pointer,
});

const condition = z.strictObject({
  kind: z.literal('condition'),
  /** A condition is not a catalogue node. */
  ref: z.null(),
  params: z.strictObject({ join: z.enum(['AND', 'OR']), rules: z.array(rule) }),
  then: pointer,
  else: pointer,
});

export const workflowNode = z.discriminatedUnion('kind', [trigger, reaction, condition]);
export type WorkflowNode = z.infer<typeof workflowNode>;

export const workflowGraph = z.strictObject({
  nodes: z.record(nodeId, workflowNode),
  /** Monotonic counter: the next created node is `node_<nextNodeId>`. */
  nextNodeId: z.int().min(0),
});
export type WorkflowGraph = z.infer<typeof workflowGraph>;
