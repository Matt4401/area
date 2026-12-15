import {
  validateStructure,
  type StructuralErrorCode,
  type WorkflowGraph,
  type WorkflowNode,
} from '@area/contracts';

/**
 * Edits of the Builder on the ADR-0022 graph (#247). Every function returns a
 * new graph and leaves its input alone, so the store can compare before/after
 * and refuse an edit before it is applied (ADR-0003: structural guard).
 */

export type Branch = 'next' | 'then' | 'else';

/** A place in the graph: the pointer `branch` of node `from`. */
export interface Slot {
  from: string;
  branch: Branch;
}

/** Why an edit was refused; shown to the user, never applied to the graph. */
export type Refusal =
  | Extract<StructuralErrorCode, 'merge' | 'cycle' | 'second_condition' | 'trigger_target'>
  | 'trigger_delete'
  | 'condition_branches';

export type EditResult = { graph: WorkflowGraph } | { refused: Refusal };

export const emptyGraph = (): WorkflowGraph => ({ nodes: {}, nextNodeId: 1 });

// JSON, not structuredClone: the store hands in Vue reactive proxies, which cannot be cloned.
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Each pointer of a node, by branch: `next`, or `then` then `else` for a condition. */
export const pointers = (node: WorkflowNode): [Branch, string | null][] =>
  node.kind === 'condition'
    ? [
        ['then', node.then],
        ['else', node.else],
      ]
    : [['next', node.next]];

/** The nodes a node leads to, in branch order. */
export const successors = (node: WorkflowNode): string[] =>
  pointers(node).flatMap(([, to]) => (to === null ? [] : [to]));

/** The pointer a slot holds: `next`, `then` or `else` of its node. */
export function target(graph: WorkflowGraph, slot: Slot): string | null {
  const node = graph.nodes[slot.from];
  if (!node) return null;
  if (node.kind === 'condition') return slot.branch === 'else' ? node.else : node.then;
  return node.next;
}

/** Points a node's branch to `to`, in place. */
export function point(node: WorkflowNode, branch: Branch, to: string | null): void {
  if (node.kind === 'condition') {
    if (branch === 'else') node.else = to;
    else node.then = to;
  } else node.next = to;
}

/** Parameter values of an Action or a REAction, by key. */
export type Params = Extract<WorkflowNode, { kind: 'reaction' }>['params'];
type Value = Params[string];

/** Sets the Action that starts the workflow, with fresh parameters. */
export function setTrigger(graph: WorkflowGraph, ref: string, params: Params = {}): WorkflowGraph {
  const next = clone(graph);
  const current = next.nodes.trigger;
  next.nodes.trigger = {
    kind: 'trigger',
    ref,
    params,
    next: current?.kind === 'trigger' ? current.next : null,
  };
  return next;
}

/**
 * Replaces the Action or REAction of a node, keeping its place. The old
 * parameters belong to the old node: they are dropped.
 */
export function changeRef(
  graph: WorkflowGraph,
  id: string,
  ref: string,
  params: Params = {},
): WorkflowGraph {
  if (id === 'trigger') return setTrigger(graph, ref, params);
  const next = clone(graph);
  const node = next.nodes[id];
  if (node?.kind === 'reaction') next.nodes[id] = { ...node, ref, params };
  return next;
}

/** Sets one parameter of a node; `undefined` removes it (the field was emptied). */
export function setParam(
  graph: WorkflowGraph,
  id: string,
  key: string,
  value: Value | undefined,
): WorkflowGraph {
  const next = clone(graph);
  const node = next.nodes[id];
  if (!node || node.kind === 'condition') return next;
  if (value === undefined) delete node.params[key];
  else node.params[key] = value;
  return next;
}

export type NewStep = { kind: 'reaction'; ref: string; params?: Params } | { kind: 'condition' };

/** Inserts a node in a slot: what followed the slot now follows the new node (`then` for a condition). */
export function insert(
  graph: WorkflowGraph,
  slot: Slot,
  step: NewStep,
): EditResult & { id?: string } {
  const next = clone(graph);
  const from = next.nodes[slot.from];
  if (!from) return { graph };
  const id = `node_${next.nextNodeId}`;
  const after = target(next, slot);
  next.nodes[id] =
    step.kind === 'condition'
      ? {
          kind: 'condition',
          ref: null,
          params: { join: 'AND', rules: [] },
          then: after,
          else: null,
        }
      : { kind: 'reaction', ref: step.ref, params: step.params ?? {}, next: after };
  next.nextNodeId += 1;
  point(from, slot.branch, id);
  return { ...guard(graph, next), id };
}

/** Removes a node and joins its predecessor to its successor. */
export function remove(graph: WorkflowGraph, id: string): EditResult {
  if (id === 'trigger') return { refused: 'trigger_delete' };
  const node = graph.nodes[id];
  if (!node) return { graph };
  let after: string | null;
  if (node.kind === 'condition') {
    if (node.then !== null && node.else !== null) return { refused: 'condition_branches' };
    after = node.then ?? node.else;
  } else after = node.next;
  const next = clone(graph);
  delete next.nodes[id];
  for (const other of Object.values(next.nodes)) {
    if (other.kind !== 'condition') {
      if (other.next === id) other.next = after;
    } else {
      if (other.then === id) other.then = after;
      if (other.else === id) other.else = after;
    }
  }
  return guard(graph, next);
}

/**
 * Empties a slot: what followed is unlinked from the trigger. That is a draft
 * (ADR-0022), drawn apart on the canvas until it is linked again.
 */
export function disconnect(graph: WorkflowGraph, slot: Slot): EditResult {
  const next = clone(graph);
  const from = next.nodes[slot.from];
  if (!from) return { graph };
  point(from, slot.branch, null);
  return guard(graph, next);
}

/** Points a slot to an existing node (a wire drawn on the canvas). */
export function connect(graph: WorkflowGraph, slot: Slot, to: string): EditResult {
  const next = clone(graph);
  const from = next.nodes[slot.from];
  if (!from || !next.nodes[to]) return { graph };
  point(from, slot.branch, to);
  return guard(graph, next);
}

const GUARDED = new Set<StructuralErrorCode>([
  'merge',
  'cycle',
  'second_condition',
  'trigger_target',
]);

/**
 * Refuses an edit that adds a structural error the graph did not have. Errors
 * already there (a missing trigger in a new workflow) do not block other edits.
 */
export function guard(before: WorkflowGraph, after: WorkflowGraph): EditResult {
  const known = new Set(validateStructure(before).map((e) => `${e.code}:${e.nodeId ?? ''}`));
  const added = validateStructure(after).find(
    (e) => GUARDED.has(e.code) && !known.has(`${e.code}:${e.nodeId ?? ''}`),
  );
  return added ? { refused: added.code as Refusal } : { graph: after };
}

export const hasCondition = (graph: WorkflowGraph): boolean =>
  Object.values(graph.nodes).some((node) => node.kind === 'condition');
