import type { WorkflowGraph, WorkflowLayout } from '@area/contracts';
import { Graph, layout as dagreLayout } from '@dagrejs/dagre';
import { pointers, successors, type Branch, type Slot } from './graph';

/**
 * What the canvas draws for a graph (#247): one card per node, one wire per
 * pointer, and an "add" button at every open end. Places come from the saved
 * `layout` (#246); a node without one is placed by dagre (#253) next to its
 * parent, where the auto layout would put it.
 */

/** A step card (`w-56`, about 108px high) and an add button (`size-8`). */
const CARD = { width: 224, height: 108 };
const ADD = { width: 32, height: 32 };
/** Space between columns and between rows of the auto layout. */
const RANK_GAP = 76;
const ROW_GAP = 48;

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
  /** Placed by its step, never dragged on its own. */
  draggable: false;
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

export type Position = { x: number; y: number };

/** An add button: at an open end (`slot`), or the empty workflow's "Add a trigger" (`null`). */
const addButton = (id: string, position: Position, slot: Slot | null): AddButton => ({
  id,
  type: 'add',
  selectable: false,
  draggable: false,
  style: { pointerEvents: 'all' },
  position,
  data: { slot },
});

const addId = (from: string, branch: Branch) => `add:${from}:${branch}`;

/** What follows a step: steps, or open ends (add buttons), in branch order. */
function children(graph: WorkflowGraph, id: string): { id: string; step: boolean }[] {
  const node = graph.nodes[id];
  if (!node) return [];
  return pointers(node).map(([branch, to]) =>
    to !== null && graph.nodes[to]
      ? { id: to, step: true }
      : { id: addId(id, branch), step: false },
  );
}

/** The steps reachable from a root, root first, each once. */
function chainFrom(graph: WorkflowGraph, root: string, seen: Set<string>): string[] {
  const ids: string[] = [];
  const queue = [root];
  while (queue.length) {
    const id = queue.shift()!;
    if (seen.has(id) || !graph.nodes[id]) continue;
    seen.add(id);
    ids.push(id);
    for (const child of children(graph, id)) if (child.step) queue.push(child.id);
  }
  return ids;
}

/**
 * The tidy place of every step and add button, by dagre, left to right. The
 * workflow from the trigger comes first; steps unlinked from it (a draft,
 * ADR-0022) are laid out in their own blocks below it, so they can be linked
 * again. Each block starts at a step nothing points to.
 */
export function autoLayout(graph: WorkflowGraph): Map<string, Position> {
  const places = new Map<string, Position>();
  const seen = new Set<string>();
  const pointed = new Set(Object.values(graph.nodes).flatMap(successors));
  const roots = [
    'trigger',
    ...Object.keys(graph.nodes).filter((id) => id !== 'trigger' && !pointed.has(id)),
    ...Object.keys(graph.nodes),
  ];
  let top = 0;
  for (const root of roots) {
    const steps = chainFrom(graph, root, seen);
    if (!steps.length) continue;
    const g = new Graph();
    g.setGraph({ rankdir: 'LR', ranksep: RANK_GAP, nodesep: ROW_GAP });
    g.setDefaultEdgeLabel(() => ({}));
    // A condition's then branch stays above its else branch.
    const constraints: { left: string; right: string }[] = [];
    for (const id of steps) {
      g.setNode(id, { ...CARD });
      const next = children(graph, id);
      for (const child of next) {
        if (!child.step) g.setNode(child.id, { ...ADD });
        g.setEdge(id, child.id);
      }
      if (next.length === 2) constraints.push({ left: next[0]!.id, right: next[1]!.id });
    }
    dagreLayout(g, { constraints });
    // dagre gives centres; xyflow wants top-left corners. A loose block starts one column in.
    const x0 = root === 'trigger' ? 0 : CARD.width + RANK_GAP;
    let bottom = top;
    for (const id of g.nodes()) {
      const { x, y, width, height } = g.node(id);
      const place = { x: x0 + x - width / 2, y: top + y - height / 2 };
      places.set(id, place);
      bottom = Math.max(bottom, place.y + height);
    }
    top = bottom + ROW_GAP * 2;
  }
  return places;
}

/**
 * Where each step and add button is drawn: its saved place, or its tidy place
 * moved along with its parent, so a new step lands next to the one before it
 * even when that one was moved by hand.
 */
export function placesOf(graph: WorkflowGraph, layout: WorkflowLayout = {}): Map<string, Position> {
  const auto = autoLayout(graph);
  const places = new Map<string, Position>();
  const parent = new Map<string, string>();
  for (const id of Object.keys(graph.nodes))
    for (const child of children(graph, id)) parent.set(child.id, id);
  const place = (id: string): Position => {
    const known = places.get(id);
    if (known) return known;
    const saved = Object.hasOwn(layout, id) ? layout[id] : undefined;
    const tidy = auto.get(id) ?? { x: 0, y: 0 };
    const from = parent.get(id);
    let result: Position;
    if (saved) result = { x: saved.x, y: saved.y };
    else if (from && auto.has(from)) {
      const base = place(from);
      const baseTidy = auto.get(from)!;
      result = { x: base.x + tidy.x - baseTidy.x, y: base.y + tidy.y - baseTidy.y };
    } else result = tidy;
    places.set(id, result);
    return result;
  };
  for (const id of auto.keys()) place(id);
  return places;
}

export function toFlow(graph: WorkflowGraph, layout: WorkflowLayout = {}): Flow {
  const flow: Flow = { nodes: [], edges: [] };
  if (!graph.nodes.trigger) {
    flow.nodes.push(addButton('add:trigger', { x: 0, y: 0 }, null));
    return flow;
  }
  const places = placesOf(graph, layout);
  for (const id of places.keys()) {
    const node = graph.nodes[id];
    if (!node) continue;
    flow.nodes.push({ id, type: 'step', position: places.get(id)!, data: { nodeId: id } });
    for (const [branch, to] of pointers(node)) {
      const slot: Slot = { from: id, branch };
      const open = to === null || !graph.nodes[to];
      const targetId = open ? addId(id, branch) : to;
      if (open) flow.nodes.push(addButton(targetId, places.get(targetId)!, slot));
      flow.edges.push({
        id: `${id}:${branch}`,
        type: 'link',
        source: id,
        target: targetId,
        sourceHandle: branch,
        // The wire to an open end already ends in an add button.
        data: { slot, insertable: !open },
      });
    }
  }
  return flow;
}

/** A layout to save: the place of every step, rounded to whole pixels. */
export function layoutOf(
  graph: WorkflowGraph,
  placeOf: (id: string) => Position | undefined,
): WorkflowLayout {
  return Object.fromEntries(
    Object.keys(graph.nodes).flatMap((id) => {
      const place = placeOf(id);
      return place ? [[id, { x: Math.round(place.x), y: Math.round(place.y) }]] : [];
    }),
  );
}

/** The tidy place of every step, as a layout to save ("Tidy up"). */
export function tidyLayout(graph: WorkflowGraph): WorkflowLayout {
  const auto = autoLayout(graph);
  return layoutOf(graph, (id) => auto.get(id));
}
