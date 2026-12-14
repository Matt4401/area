import { describe, expect, test } from 'vitest';
import { createWorkflowRequest, MAX_GRAPH_NODES, workflowLayout } from './workflow.js';

const trigger = { kind: 'trigger', ref: 'a.b', params: {}, next: null };
const graph = (count: number) => ({
  nextNodeId: count,
  nodes: {
    trigger,
    ...Object.fromEntries(
      Array.from({ length: count - 1 }, (_, i) => [
        `node_${i + 1}`,
        { kind: 'reaction', ref: 'a.c', params: {}, next: null },
      ]),
    ),
  },
});

describe('createWorkflowRequest', () => {
  test('trims the name and refuses an empty or longer than 100', () => {
    expect(createWorkflowRequest.parse({ name: '  hi ', graph: graph(1) }).name).toBe('hi');
    for (const name of ['  ', 'x'.repeat(101)])
      expect(createWorkflowRequest.safeParse({ name, graph: graph(1) }).success).toBe(false);
  });

  test('refuses a graph of more than MAX_GRAPH_NODES nodes', () => {
    expect(
      createWorkflowRequest.safeParse({ name: 'w', graph: graph(MAX_GRAPH_NODES) }).success,
    ).toBe(true);
    expect(
      createWorkflowRequest.safeParse({ name: 'w', graph: graph(MAX_GRAPH_NODES + 1) }).success,
    ).toBe(false);
  });
});

describe('workflowLayout', () => {
  test('takes finite positions by node id, and is optional on save', () => {
    expect(workflowLayout.parse({ trigger: { x: 0, y: -12.5 } })).toEqual({
      trigger: { x: 0, y: -12.5 },
    });
    expect(createWorkflowRequest.parse({ name: 'w', graph: graph(1) })).not.toHaveProperty(
      'layout',
    );
  });

  test('refuses a position that is not two finite numbers, or too many positions', () => {
    for (const position of [
      { x: 1 },
      { x: 1, y: Infinity },
      { x: '1', y: 2 },
      { x: 1, y: 2, z: 3 },
    ])
      expect(workflowLayout.safeParse({ trigger: position }).success).toBe(false);
    const many = (n: number) =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`node_${i}`, { x: i, y: i }]));
    expect(workflowLayout.safeParse(many(MAX_GRAPH_NODES)).success).toBe(true);
    expect(workflowLayout.safeParse(many(MAX_GRAPH_NODES + 1)).success).toBe(false);
  });
});
