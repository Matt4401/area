import { z } from 'zod';
import type { NodeDescriptor, ParamDescriptor } from '../catalog/manifest.js';
import type { WorkflowGraph } from './graph.js';

/** Catalogue rules of ADR-0022: the node exists, has the right kind, and its params fit its descriptor. */

/** Every catalogue node by `ref`, with the kind of list it comes from. */
export type NodeCatalogue = Record<string, { kind: 'action' | 'reaction'; node: NodeDescriptor }>;

export type CatalogueErrorCode =
  'unknown_ref' | 'wrong_kind' | 'missing_param' | 'unknown_param' | 'invalid_value';

export interface CatalogueError {
  code: CatalogueErrorCode;
  nodeId: string;
  /** The param that failed; absent for a `ref` error. */
  param?: string;
  message: string;
}

/** A string that is exactly one `{{ ... }}`: checked by `validateReferences`, not by its type. */
const isReference = (value: unknown) =>
  typeof value === 'string' && /^\{\{[^{}]*\}\}$/.test(value.trim());

/** A pattern that is not a valid regex is the connector's bug: the value is accepted. */
function matches(pattern: string, value: string): boolean {
  try {
    return new RegExp(pattern).test(value);
  } catch {
    return true;
  }
}

/** Why a literal does not fit its descriptor, or `undefined` when it does. */
function misfit(param: ParamDescriptor, value: unknown): string | undefined {
  const outOfRange = (n: number) =>
    (param.type === 'number' || param.type === 'duration') &&
    ((param.min !== undefined && n < param.min) || (param.max !== undefined && n > param.max))
      ? `must be between ${param.min ?? '-∞'} and ${param.max ?? '∞'}`
      : undefined;
  switch (param.type) {
    case 'string':
    case 'text': {
      if (typeof value !== 'string') return 'must be a string';
      if ('minLength' in param && param.minLength !== undefined && value.length < param.minLength)
        return `must have at least ${param.minLength} characters`;
      if (param.maxLength !== undefined && value.length > param.maxLength)
        return `must have at most ${param.maxLength} characters`;
      if ('pattern' in param && param.pattern && !matches(param.pattern, value))
        return 'does not match its pattern';
      return;
    }
    case 'number':
    case 'duration': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'must be a number';
      if ((param.type === 'duration' || param.integer) && !Number.isInteger(value))
        return 'must be an integer';
      return outOfRange(value);
    }
    case 'boolean':
      return typeof value === 'boolean' ? undefined : 'must be a boolean';
    case 'datetime':
      return typeof value === 'string' && z.iso.datetime().safeParse(value).success
        ? undefined
        : 'must be an ISO 8601 datetime';
    case 'select': {
      const values = param.multiple ? value : [value];
      if (!Array.isArray(values) || values.some((v) => typeof v !== 'string'))
        return param.multiple ? 'must be a list of strings' : 'must be a string';
      // A dynamic select takes its choices from the user's account: only its shape is checked.
      if ('options' in param) {
        const allowed = param.options.map((option) => option.value);
        if (values.some((v) => !isReference(v) && !allowed.includes(v as string)))
          return `must be one of ${allowed.join(', ')}`;
      }
      return;
    }
  }
}

/**
 * Returns every catalogue error of the graph; `[]` when valid. Takes a parsed graph and
 * checks every node, reachable or not. A deprecated node is allowed; conditions have no `ref`.
 */
export function validateCatalogue(
  graph: WorkflowGraph,
  catalogue: NodeCatalogue,
): CatalogueError[] {
  const errors: CatalogueError[] = [];
  for (const [nodeId, node] of Object.entries(graph.nodes)) {
    if (node.kind === 'condition') continue;
    const add = (code: CatalogueErrorCode, message: string, param?: string) =>
      errors.push({ code, nodeId, message: `${nodeId}: ${message}`, ...(param && { param }) });

    const entry = Object.hasOwn(catalogue, node.ref) ? catalogue[node.ref] : undefined;
    if (!entry) {
      add('unknown_ref', `${node.ref} is not in the catalogue.`);
      continue;
    }
    const expected = node.kind === 'trigger' ? 'action' : 'reaction';
    if (entry.kind !== expected) {
      add('wrong_kind', `${node.ref} is a ${entry.kind}, but a ${node.kind} needs a ${expected}.`);
      continue;
    }

    const declared = new Map(entry.node.params.map((param) => [param.key, param]));
    for (const key of Object.keys(node.params))
      if (!declared.has(key)) add('unknown_param', `${node.ref} has no param ${key}.`, key);
    for (const [key, param] of declared) {
      const value = node.params[key];
      if (value === undefined) {
        if (param.required !== false) add('missing_param', `param ${key} is required.`, key);
        continue;
      }
      if (isReference(value)) continue;
      const why = misfit(param, value);
      if (why) add('invalid_value', `param ${key} ${why}.`, key);
    }
  }
  return errors;
}
