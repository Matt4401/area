import { describe, expect, test } from 'vitest';
import type { NodeDescriptor } from '../catalog/manifest.js';
import { validateCatalogue, type NodeCatalogue } from './catalogue.js';
import { workflowGraph, type WorkflowGraph } from './graph.js';

const text = { en: 'x' };
const node = (
  id: string,
  params: NodeDescriptor['params'],
  deprecated?: boolean,
): NodeDescriptor => ({
  id,
  label: text,
  description: text,
  params,
  outputs: [],
  ...(deprecated && { deprecated }),
});

const catalogue: NodeCatalogue = {
  'github.issue_opened': { kind: 'action', node: node('github.issue_opened', []) },
  'demo.old': { kind: 'reaction', node: node('demo.old', [], true) },
  'demo.act': {
    kind: 'reaction',
    node: node('demo.act', [
      { key: 'title', type: 'string', label: text, minLength: 2, pattern: '^[a-z]+$' },
      { key: 'count', type: 'number', label: text, min: 1, max: 5, integer: true },
      { key: 'on', type: 'boolean', label: text, required: false },
      { key: 'every', type: 'duration', label: text, required: false, min: 60 },
      { key: 'at', type: 'datetime', label: text, required: false },
      {
        key: 'level',
        type: 'select',
        label: text,
        required: false,
        options: [{ value: 'low', label: text }],
      },
      { key: 'repo', type: 'select', label: text, required: false, source: 'dynamic' },
    ]),
  },
};

const good = { title: 'abc', count: 3 };
const graph = (
  params: Record<string, unknown> = good,
  ref = 'demo.act',
  first = 'github.issue_opened',
) =>
  workflowGraph.parse({
    nextNodeId: 2,
    nodes: {
      trigger: { kind: 'trigger', ref: first, params: {}, next: 'node_1' },
      node_1: { kind: 'reaction', ref, params, next: null },
    },
  }) as WorkflowGraph;
const found = (g: WorkflowGraph) => validateCatalogue(g, catalogue);
const codes = (g: WorkflowGraph) => found(g).map((e) => e.code);

describe('validateCatalogue', () => {
  test('accepts valid params, optional ones included, and a deprecated node', () => {
    const all = {
      ...good,
      on: true,
      every: 60,
      at: '2026-12-14T10:00:00Z',
      level: 'low',
      repo: 'any',
    };
    expect(found(graph(all))).toEqual([]);
    expect(found(graph({}, 'demo.old'))).toEqual([]);
  });

  test('refuses an unknown ref and a wrong kind', () => {
    expect(codes(graph(good, 'demo.nope'))).toEqual(['unknown_ref']);
    expect(codes(graph(good, 'github.issue_opened'))).toEqual(['wrong_kind']);
    expect(codes(graph(good, 'demo.act', 'demo.act'))).toEqual(['wrong_kind']);
  });

  test('refuses a missing required param and an unknown param key', () => {
    expect(codes(graph({ count: 3 }))).toEqual(['missing_param']);
    expect(codes(graph({ ...good, nope: 1 }))).toEqual(['unknown_param']);
  });

  test('refuses literals that break their descriptor', () => {
    const bad = (params: Record<string, unknown>) => codes(graph({ ...good, ...params }));
    expect(bad({ title: 'a' })).toEqual(['invalid_value']); // minLength
    expect(bad({ title: 'ABC' })).toEqual(['invalid_value']); // pattern
    expect(bad({ count: 9 })).toEqual(['invalid_value']); // max
    expect(bad({ count: 1.5 })).toEqual(['invalid_value']); // integer
    expect(bad({ count: '3' })).toEqual(['invalid_value']); // type
    expect(bad({ on: 'yes' })).toEqual(['invalid_value']);
    expect(bad({ every: 30 })).toEqual(['invalid_value']); // min
    expect(bad({ at: 'tomorrow' })).toEqual(['invalid_value']);
    expect(bad({ level: 'high' })).toEqual(['invalid_value']); // not an option
    expect(bad({ repo: 7 })).toEqual(['invalid_value']); // dynamic select is a string
  });

  test('a whole-value reference passes for any type, a partial one does not', () => {
    const ref = '{{ trigger.n }}';
    expect(
      found(graph({ title: ref, count: ref, on: ref, every: ref, at: ref, level: ref })),
    ).toEqual([]);
    expect(codes(graph({ ...good, count: 'x {{ trigger.n }}' }))).toEqual(['invalid_value']);
  });

  test('skips a pattern that is not a valid regex', () => {
    const broken: NodeCatalogue = {
      ...catalogue,
      'demo.act': {
        kind: 'reaction',
        node: node('demo.act', [{ key: 'title', type: 'string', label: text, pattern: '(' }]),
      },
    };
    expect(validateCatalogue(graph({ title: 'x' }), broken)).toEqual([]);
  });

  test('names the node and the param', () => {
    const [error] = found(graph({ ...good, count: 9 }));
    expect(error).toMatchObject({ nodeId: 'node_1', param: 'count' });
    expect(error!.message).toContain('node_1');
    expect(error!.message).toContain('count');
  });
});
