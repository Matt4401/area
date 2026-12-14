import type { WorkflowGraph } from '@area/contracts';
import type { Branch, Slot } from './graph';

/**
 * What the canvas draws for a graph (#247): one card per node, one wire per
 * pointer, and an "add" button at every open end. Placement is a plain grid
 * (column = steps from the trigger, row = branch) until dagre lands (#253).
 */

export const COLUMN = 300;
export const ROW = 180;
/** Moves an add button (32px) to the middle of a card (about 108px) so its wire stays level. */
const ADD_OFFSET = 38;

export interface StepCard {
  id: string;
  type: 'step';
  position: { x: number; y: number };
  data: { nodeId: string };
}
export interface AddButton {
  id: string;
  type: 'add';
  /** A button, not a step: clicking it must not select it (and close the panel). */
  selectable: false;
  /** xyflow turns pointer events off on a node it cannot select: the button needs them. */
  style: { pointerEvents: 'all' };
  position: { x: number; y: number };
  /** No slot: the empty workflow's "Add a trigger". */
  data: { slot: Slot | null };
}
export interface Wire {
  id: string;
  type: 'link';
  source: string;
  target: string;
  sourceHandle: Branch;
  data: { slot: Slot; insertable: boolean };
}

export interface Flow {
  nodes: (StepCard | AddButton)[];
  edges: Wire[];
}

const pointers = (node: WorkflowGraph['nodes'][string]): [Branch, string | null][] =>
  node.kind === 'condition'
    ? [
        ['then', node.then],
        ['else', node.else],
      ]
    : [['next', node.next]];

/** An add button: at an open end (`slot`), or the empty workflow's "Add a trigger" (`null`). */
const addButton = (id: string, position: AddButton['position'], slot: Slot | null): AddButton => ({
  id,
  type: 'add',
  selectable: false,
  style: { pointerEvents: 'all' },
  position,
  data: { slot },
});

export function toFlow(graph: WorkflowGraph): Flow {
  const flow: Flow = { nodes: [], edges: [] };
  if (!graph.nodes.trigger) {
    flow.nodes.push(addButton('add:trigger', { x: 0, y: 0 }, null));
    return flow;
  }
  // Walk from the trigger; a graph that passed the guard is a tree with one path per branch.
  const seen = new Set<string>();
  const queue: { id: string; column: number; row: number }[] = [
    { id: 'trigger', column: 0, row: 0 },
  ];
  while (queue.length) {
    const { id, column, row } = queue.shift()!;
    const node = graph.nodes[id];
    if (!node || seen.has(id)) continue;
    seen.add(id);
    flow.nodes.push({
      id,
      type: 'step',
      position: { x: column * COLUMN, y: row * ROW },
      data: { nodeId: id },
    });
    for (const [branch, to] of pointers(node)) {
      const slot: Slot = { from: id, branch };
      const nextRow = branch === 'else' ? row + 1 : row;
      const targetId = to ?? `add:${id}:${branch}`;
      if (to === null)
        flow.nodes.push(
          addButton(targetId, { x: (column + 1) * COLUMN, y: nextRow * ROW + ADD_OFFSET }, slot),
        );
      else queue.push({ id: to, column: column + 1, row: nextRow });
      flow.edges.push({
        id: `${id}:${branch}`,
        type: 'link',
        source: id,
        target: targetId,
        sourceHandle: branch,
        // The wire to an open end already ends in an add button.
        data: { slot, insertable: to !== null },
      });
    }
  }
  return flow;
}
