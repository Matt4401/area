import { describe, expect, test } from 'vitest';
import { workflowGraph, type WorkflowGraph } from './graph.js';
import { validateStructure } from './structure.js';

const reaction = (next: string | null) => ({
  kind: 'reaction',
  ref: 'discord.send_message',
  params: {},
  next,
});
const condition = (then: string | null, otherwise: string | null) => ({
  kind: 'condition',
  ref: null,
  params: { join: 'AND', rules: [] },
  then,
  else: otherwise,
});

// trigger -> condition -> then: node_2..node_5 (four reactions), else: null
const graph = (
  mutate: (nodes: Record<string, unknown>, g: Record<string, unknown>) => void = () => {},
) => {
  const nodes: Record<string, unknown> = {
    trigger: { kind: 'trigger', ref: 'github.issue_opened', params: {}, next: 'node_1' },
    node_1: condition('node_2', null),
    node_2: reaction('node_3'),
    node_3: reaction('node_4'),
    node_4: reaction('node_5'),
    node_5: reaction(null),
  };
  const g: Record<string, unknown> = { nodes, nextNodeId: 6 };
  mutate(nodes, g);
  return workflowGraph.parse(g) as WorkflowGraph;
};
const codes = (g: WorkflowGraph) => validateStructure(g).map((e) => e.code);

describe('validateStructure', () => {
  test('accepts a trigger, four reactions and a condition with a null branch', () => {
    expect(validateStructure(graph())).toEqual([]);
  });

  test('accepts both branches set, and no condition at all', () => {
    const both = graph((n) => {
      n.node_1 = condition('node_2', 'node_3');
      n.node_2 = reaction(null);
      n.node_3 = reaction(null);
      delete n.node_4;
      delete n.node_5;
    });
    expect(validateStructure(both)).toEqual([]);
    const none = graph((n) => {
      n.trigger = { ...(n.trigger as object), next: 'node_2' };
      delete n.node_1;
    });
    expect(validateStructure(none)).toEqual([]);
  });

  test('has no maximum on reactions', () => {
    const g = graph((n, g) => {
      n.node_5 = reaction('node_6');
      for (let i = 6; i < 506; i++) n[`node_${i}`] = reaction(i < 505 ? `node_${i + 1}` : null);
      g.nextNodeId = 506;
    });
    expect(validateStructure(g)).toEqual([]);
  });

  test('refuses a missing trigger', () => {
    expect(codes(graph((n) => delete n.trigger))).toEqual(['missing_trigger']);
  });

  test('refuses a trigger key that holds another kind', () => {
    expect(codes(graph((n) => (n.trigger = reaction('node_1'))))).toContain('trigger_kind');
  });

  test('refuses a trigger under a node_<n> key', () => {
    const t = { kind: 'trigger', ref: 'a.b', params: {}, next: null };
    expect(codes(graph((n) => (n.node_5 = t)))).toEqual(['extra_trigger']);
  });

  test('refuses a pointer to the trigger', () => {
    expect(codes(graph((n) => (n.node_5 = reaction('trigger'))))).toEqual(['trigger_target']);
  });

  test('refuses a dangling pointer', () => {
    const errors = validateStructure(graph((n) => (n.node_5 = reaction('node_9'))));
    expect(errors).toMatchObject([{ code: 'dangling_pointer', nodeId: 'node_5' }]);
  });

  test('refuses a merge, including then equal to else', () => {
    expect(codes(graph((n) => (n.node_1 = condition('node_2', 'node_3'))))).toEqual(['merge']);
    expect(codes(graph((n) => (n.node_1 = condition('node_2', 'node_2'))))).toEqual(['merge']);
  });

  test('refuses a cycle once, without also calling it an orphan', () => {
    const g = graph((n, g) => {
      n.node_6 = reaction('node_7');
      n.node_7 = reaction('node_6');
      g.nextNodeId = 8;
    });
    expect(validateStructure(g)).toMatchObject([{ code: 'cycle' }]);
  });

  test('refuses a cycle back into the chain and a self loop', () => {
    expect(codes(graph((n) => (n.node_5 = reaction('node_3'))))).toContain('cycle');
    expect(codes(graph((n) => (n.node_5 = reaction('node_5'))))).toContain('cycle');
  });

  test('refuses an orphan', () => {
    const g = graph((n, g) => ((n.node_6 = reaction(null)), (g.nextNodeId = 7)));
    expect(validateStructure(g)).toMatchObject([{ code: 'orphan', nodeId: 'node_6' }]);
  });

  test('refuses a second condition, nested or not', () => {
    const nested = graph((n, g) => ((n.node_2 = condition('node_3', null)), (g.nextNodeId = 6)));
    expect(codes(nested)).toEqual(['second_condition']);
    const chained = graph((n) => (n.node_5 = condition(null, null)));
    expect(codes(chained)).toEqual(['second_condition']);
  });

  test('refuses a nextNodeId that is not above every id', () => {
    expect(codes(graph((_, g) => (g.nextNodeId = 5)))).toEqual(['next_node_id']);
  });

  test('a duplicate id cannot exist: the last key wins', () => {
    const g = workflowGraph.parse(
      JSON.parse(JSON.stringify(graph()).replace('"node_5":', '"node_2":')),
    );
    expect(Object.keys(g.nodes)).toHaveLength(5);
  });
});
