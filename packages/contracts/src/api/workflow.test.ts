import { describe, expect, test } from 'vitest';
import { createWorkflowRequest, MAX_GRAPH_NODES } from './workflow.js';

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
