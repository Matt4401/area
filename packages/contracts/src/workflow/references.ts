import type { OutputDescriptor } from '../catalog/manifest.js';
import type { WorkflowGraph, WorkflowNode } from './graph.js';
import { parseTemplate, splitPath } from './template.js';

/** `{{ node.key }}` and `{{ str(node.key) }}` references of ADR-0022. They only substitute data. */

/** Declared outputs per catalogue node id (`ref`). */
export type ReferenceCatalogue = Record<string, readonly OutputDescriptor[]>;

export type ReferenceErrorCode =
  | 'invalid_reference'
  | 'unknown_function'
  | 'unknown_node'
  | 'not_earlier'
  | 'condition_source'
  | 'unknown_ref'
  | 'unknown_key';

export interface ReferenceError {
  code: ReferenceErrorCode;
  /** The node holding the reference. */
  nodeId: string;
  /** The reference as written, without braces. */
  reference: string;
  message: string;
}

const successors = (node: WorkflowNode): string[] =>
  (node.kind === 'condition' ? [node.then, node.else] : [node.next]).filter(
    (id): id is string => id !== null,
  );

/** Every string of a JSON value that may hold references. */
function* strings(value: unknown): Generator<string> {
  if (typeof value === 'string') yield value;
  else if (Array.isArray(value)) for (const item of value) yield* strings(item);
  else if (value && typeof value === 'object')
    for (const item of Object.values(value)) yield* strings(item);
}

/** The references of a text: the `node.key` path, or `null` for a malformed one (with what was written). */
const referencesIn = (text: string) =>
  parseTemplate(text).flatMap((segment) =>
    typeof segment === 'string'
      ? []
      : [
          {
            path: 'invalid' in segment ? null : segment.path,
            written: 'invalid' in segment ? segment.invalid : segment.path,
            code: 'invalid' in segment ? segment.code : undefined,
          },
        ],
  );

/**
 * Checks that every reference names a node placed earlier on the same path and a key that
 * node declares in the catalogue. Takes a structurally valid graph; unreachable nodes are skipped.
 */
export function validateReferences(
  graph: WorkflowGraph,
  catalogue: ReferenceCatalogue,
): ReferenceError[] {
  const { nodes } = graph;
  const errors: ReferenceError[] = [];
  if (!nodes.trigger) return errors;

  // Branches never merge, so every node has one parent and its ancestors are its path.
  const parent = new Map<string, string | null>([['trigger', null]]);
  const order = ['trigger'];
  for (let i = 0; i < order.length; i++)
    for (const target of successors(nodes[order[i]!]!))
      if (nodes[target] && !parent.has(target)) {
        parent.set(target, order[i]!);
        order.push(target);
      }
  const isEarlier = (target: string, from: string) => {
    for (let id = parent.get(from); id; id = parent.get(id)) if (id === target) return true;
    return false;
  };

  for (const id of order) {
    const node = nodes[id]!;
    const check = ({
      path,
      written,
      code,
    }: {
      path: string | null;
      written: string;
      code?: ReferenceErrorCode;
    }) => {
      const reference = written;
      const fail = (code: ReferenceErrorCode, why: string) =>
        errors.push({ code, nodeId: id, reference, message: `${id}: {{ ${reference} }} ${why}.` });
      const [target, key] = splitPath(path ?? '');
      if (code === 'unknown_function') return fail(code, 'uses a function; only str() exists');
      if (!path || !key)
        return fail('invalid_reference', 'must look like node.key or str(node.key)');
      const source = nodes[target];
      if (!source) return fail('unknown_node', `names ${target}, which does not exist`);
      if (!isEarlier(target, id))
        return fail('not_earlier', `names ${target}, which is not before ${id} on its path`);
      if (source.kind === 'condition')
        return fail('condition_source', `names ${target}, a condition, which publishes nothing`);
      if (!Object.hasOwn(catalogue, source.ref))
        return fail(
          'unknown_ref',
          `names ${target}, whose node ${source.ref} is not in the catalogue`,
        );
      if (!catalogue[source.ref]!.some((output) => output.key === key))
        fail('unknown_key', `names ${key}, which ${target} does not declare`);
    };

    if (node.kind === 'condition') {
      for (const rule of node.params.rules) {
        check({ path: rule.key, written: rule.key }); // a rule key is a bare reference path
        if (typeof rule.value === 'string') referencesIn(rule.value).forEach(check);
      }
    } else for (const text of strings(node.params)) referencesIn(text).forEach(check);
  }
  return errors;
}
