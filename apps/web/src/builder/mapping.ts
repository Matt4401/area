import type { WorkflowGraph, WorkflowNode } from '@area/contracts';

/**
 * Data mapping (#249): `{{ node.key }}` references of ADR-0022 inside text
 * parameters. The stored value stays plain text; the editor shows each
 * reference as a chip. `\{{` is a literal `{{`.
 */

export type Segment =
  | { kind: 'text'; text: string }
  /** `reference` is what is between the braces, trimmed; `start`/`end` index the raw text. */
  | { kind: 'reference'; reference: string; start: number; end: number };

/** Splits a text into plain parts and references, like `validateReferences` reads them. */
export function segments(text: string): Segment[] {
  const parts: Segment[] = [];
  let last = 0;
  for (const match of text.matchAll(/\\\{\{|\{\{\s*([^{}]*?)\s*\}\}/g)) {
    if (match[0] === '\\{{') continue;
    const start = match.index;
    if (start > last) parts.push({ kind: 'text', text: text.slice(last, start) });
    parts.push({ kind: 'reference', reference: match[1]!, start, end: start + match[0].length });
    last = start + match[0].length;
  }
  if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) });
  return parts;
}

export const referenceTo = (nodeId: string, key: string) => `{{ ${nodeId}.${key} }}`;

const successors = (node: WorkflowNode): string[] =>
  (node.kind === 'condition' ? [node.then, node.else] : [node.next]).filter(
    (id): id is string => id !== null,
  );

/**
 * The nodes before `nodeId` on its path, trigger first: the only ones whose data
 * it may use. Branches never merge, so each node has one parent. Conditions
 * publish nothing and are left out.
 */
export function earlierNodes(graph: WorkflowGraph, nodeId: string): string[] {
  const parent = new Map<string, string>();
  const queue = graph.nodes.trigger ? ['trigger'] : [];
  for (let i = 0; i < queue.length; i++) {
    const node = graph.nodes[queue[i]!]!;
    for (const next of successors(node))
      if (graph.nodes[next] && !parent.has(next) && next !== 'trigger') {
        parent.set(next, queue[i]!);
        queue.push(next);
      }
  }
  const path: string[] = [];
  for (let id = parent.get(nodeId); id; id = parent.get(id)) path.unshift(id);
  return path.filter((id) => graph.nodes[id]?.kind !== 'condition');
}

/** Removes the reference found at `start` (as returned by `segments`). */
export function removeAt(text: string, start: number): string {
  const found = segments(text).find((part) => part.kind === 'reference' && part.start === start);
  if (!found || found.kind !== 'reference') return text;
  return text.slice(0, found.start) + text.slice(found.end);
}

/**
 * Inserts a reference at the caret. When the user just typed `{{` right before
 * the caret, that `{{` is replaced instead of kept.
 */
export function insertAt(
  text: string,
  caret: number,
  reference: string,
): { text: string; caret: number } {
  const typed = text.slice(Math.max(0, caret - 2), caret) === '{{' ? 2 : 0;
  const before = text.slice(0, caret - typed);
  const after = text.slice(caret);
  return { text: before + reference + after, caret: before.length + reference.length };
}
