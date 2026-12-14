import type { WorkflowGraph, WorkflowNode } from '@area/contracts';
import { guard, target, type Branch, type EditResult, type Slot } from './graph';

/**
 * Copy and paste of steps (#252). A copy keeps its wires and the `{{ node.key }}`
 * references between the copied steps; once pasted they point to the new steps.
 * References to steps outside the copy are kept as they are.
 */

/** Copied steps in workflow order, with their ids at copy time. */
export interface Clip {
  steps: [string, WorkflowNode][];
}

const successors = (node: WorkflowNode): (string | null)[] =>
  node.kind === 'condition' ? [node.then, node.else] : [node.next];

/** Every node id in the order a reader follows the wires: trigger first, then loose chains. */
export function workflowOrder(graph: WorkflowGraph): string[] {
  const seen: string[] = [];
  const visit = (id: string | null) => {
    if (!id || seen.includes(id) || !graph.nodes[id]) return;
    seen.push(id);
    successors(graph.nodes[id]!).forEach(visit);
  };
  visit('trigger');
  for (const id of Object.keys(graph.nodes)) visit(id);
  return seen;
}

/** Copies steps; the trigger is left out (a workflow has one). */
export function copy(graph: WorkflowGraph, ids: readonly string[]): Clip | undefined {
  const steps = workflowOrder(graph)
    .filter((id) => id !== 'trigger' && ids.includes(id))
    .map((id): [string, WorkflowNode] => [id, JSON.parse(JSON.stringify(graph.nodes[id]))]);
  return steps.length ? { steps } : undefined;
}

/** `{{ old.key }}` → `{{ new.key }}` for the ids of the copy; `\{{` stays literal. */
function remapText(text: string, ids: Map<string, string>): string {
  return text.replace(/(\\)?\{\{(\s*)([^.{}\s]+)\./g, (match, escaped, space, id) =>
    !escaped && ids.has(id) ? `{{${space}${ids.get(id)}.` : match,
  );
}
function remapValue<T>(value: T, ids: Map<string, string>): T {
  if (typeof value === 'string') return remapText(value, ids) as T;
  if (Array.isArray(value)) return value.map((item) => remapValue(item, ids)) as T;
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, remapValue(item, ids)]),
    ) as T;
  return value;
}
/** A rule key is a path without braces: `old.key`. */
const remapPath = (path: string, ids: Map<string, string>) => {
  const [id, ...rest] = path.split('.');
  return ids.has(id!) ? [ids.get(id!), ...rest].join('.') : path;
};

/** The last empty slot of a pasted chain, following `next`, then `then`, then `else`. */
function end(graph: WorkflowGraph, id: string): Slot {
  for (;;) {
    const node = graph.nodes[id]!;
    const branches: Branch[] = node.kind === 'condition' ? ['then', 'else'] : ['next'];
    const open = branches.find((branch) => target(graph, { from: id, branch }) === null);
    if (open) return { from: id, branch: open };
    id = target(graph, { from: id, branch: branches[0]! })!;
  }
}

function setSlot(graph: WorkflowGraph, slot: Slot, to: string | null) {
  const node = graph.nodes[slot.from]!;
  if (node.kind === 'condition') node[slot.branch === 'else' ? 'else' : 'then'] = to;
  else node.next = to;
}

/**
 * Pastes a copy in a slot: its first steps one after the other, then what the
 * slot pointed to. Refused like any edit that would break the structure (a
 * second condition, for one).
 */
export function paste(
  graph: WorkflowGraph,
  clip: Clip,
  slot: Slot,
): EditResult & { ids?: string[] } {
  const next: WorkflowGraph = JSON.parse(JSON.stringify(graph));
  if (!next.nodes[slot.from]) return { graph };
  const ids = new Map<string, string>();
  for (const [old] of clip.steps) ids.set(old, `node_${next.nextNodeId++}`);
  const inCopy = (to: string | null) => (to && ids.has(to) ? ids.get(to)! : null);

  const targets = new Set<string>();
  for (const [old, node] of clip.steps) {
    const copied: WorkflowNode =
      node.kind === 'condition'
        ? {
            ...node,
            then: inCopy(node.then),
            else: inCopy(node.else),
            params: {
              join: node.params.join,
              rules: node.params.rules.map((rule) => ({
                ...rule,
                key: remapPath(rule.key, ids),
                value: remapValue(rule.value, ids),
              })),
            },
          }
        : node.kind === 'reaction'
          ? { ...node, next: inCopy(node.next), params: remapValue(node.params, ids) }
          : node;
    next.nodes[ids.get(old)!] = copied;
    successors(copied).forEach((to) => to && targets.add(to));
  }

  // Steps with no parent in the copy start a chain; chains follow each other.
  const after = target(next, slot);
  const heads = [...ids.values()].filter((id) => !targets.has(id));
  setSlot(next, slot, heads[0]!);
  heads.forEach((head, index) => setSlot(next, end(next, head), heads[index + 1] ?? after));
  const result = guard(graph, next);
  return 'refused' in result ? result : { ...result, ids: [...ids.values()] };
}
