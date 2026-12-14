import type { WorkflowGraph, WorkflowNode } from './graph.js';

/** Structural rules of ADR-0022. Takes a parsed graph; shape is the schema's job. */

export type StructuralErrorCode =
  | 'missing_trigger'
  | 'trigger_kind'
  | 'extra_trigger'
  | 'trigger_target'
  | 'dangling_pointer'
  | 'merge'
  | 'cycle'
  | 'orphan'
  | 'second_condition'
  | 'next_node_id';

export interface StructuralError {
  code: StructuralErrorCode;
  /** The node to highlight; absent when the graph has no such node. */
  nodeId?: string;
  message: string;
}

const successors = (node: WorkflowNode): string[] =>
  (node.kind === 'condition' ? [node.then, node.else] : [node.next]).filter(
    (id): id is string => id !== null,
  );

/** Returns every structural error of the graph, once per cause; `[]` when valid. */
export function validateStructure(graph: WorkflowGraph): StructuralError[] {
  const { nodes } = graph;
  const ids = Object.keys(nodes);
  const errors: StructuralError[] = [];
  const add = (code: StructuralErrorCode, message: string, nodeId?: string) =>
    errors.push({ code, message, ...(nodeId && { nodeId }) });

  // Trigger: exactly one, under the key `trigger`.
  if (!nodes.trigger) add('missing_trigger', 'The workflow has no trigger.');
  else if (nodes.trigger.kind !== 'trigger')
    add('trigger_kind', 'The node `trigger` must be a trigger.', 'trigger');
  for (const id of ids)
    if (id !== 'trigger' && nodes[id]!.kind === 'trigger')
      add('extra_trigger', `${id} is a trigger; only \`trigger\` may be.`, id);

  // Pointers: existing targets, nothing targets the trigger, at most one predecessor.
  const inDegree = new Map<string, number>();
  for (const id of ids)
    for (const target of successors(nodes[id]!)) {
      if (!nodes[target]) add('dangling_pointer', `${id} points to missing node ${target}.`, id);
      else if (target === 'trigger') add('trigger_target', `${id} points to the trigger.`, id);
      else inDegree.set(target, (inDegree.get(target) ?? 0) + 1);
    }
  for (const [id, count] of inDegree)
    if (count > 1) add('merge', `${id} has ${count} predecessors; branches never merge.`, id);

  // Cycles: iterative DFS (chains are unbounded). Dangling and trigger pointers are already reported.
  const isLink = (t: string) => nodes[t] && t !== 'trigger';
  const cyclic = new Set<string>();
  const state = new Map<string, 'open' | 'done'>();
  for (const root of ids) {
    if (state.has(root)) continue;
    const path: string[] = [root];
    const todo = [successors(nodes[root]!).filter(isLink)];
    state.set(root, 'open');
    while (path.length) {
      const next = todo[todo.length - 1]!.pop();
      if (next === undefined) {
        state.set(path.pop()!, 'done');
        todo.pop();
      } else if (state.get(next) === 'open') {
        path.slice(path.indexOf(next)).forEach((id) => cyclic.add(id));
        add('cycle', `${next} is part of a cycle.`, next);
      } else if (!state.has(next)) {
        state.set(next, 'open');
        path.push(next);
        todo.push(successors(nodes[next]!).filter(isLink));
      }
    }
  }

  // Reachability from the trigger; without a trigger every node would be an orphan.
  if (nodes.trigger) {
    const seen = new Set(['trigger']);
    const queue = ['trigger'];
    for (let id = queue.pop(); id; id = queue.pop())
      for (const target of successors(nodes[id]!))
        if (nodes[target] && !seen.has(target)) {
          seen.add(target);
          queue.push(target);
        }
    for (const id of ids)
      if (!seen.has(id) && !cyclic.has(id))
        add('orphan', `${id} is not reachable from the trigger.`, id);
  }

  // At most one condition, never nested (a nested one is a second one).
  ids
    .filter((id) => nodes[id]!.kind === 'condition')
    .slice(1)
    .forEach((id) => add('second_condition', `${id} is a second condition; one at most.`, id));

  // The counter must stay above every existing id so an id is never reused.
  const max = Math.max(
    -1,
    ...ids.map((id) => Number(id.slice('node_'.length))).filter(Number.isInteger),
  );
  if (graph.nextNodeId <= max)
    add('next_node_id', `nextNodeId ${graph.nextNodeId} must be above node_${max}.`);

  return errors;
}
