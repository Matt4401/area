import { describe, expect, test } from 'vitest';
import { workflowGraph } from './graph.js';

const reaction = (next: string | null) => ({
  kind: 'reaction',
  ref: 'discord.send_message',
  params: { channel: '#bugs', text: '{{ trigger.title }}' },
  next,
});

// The demo graph of ADR-0022, plus a longer chain behind `then`.
type Loose = { nextNodeId?: number; nodes: Record<string, Record<string, unknown>> };
const graph = (): Loose => ({
  nextNodeId: 7,
  nodes: {
    trigger: {
      kind: 'trigger',
      ref: 'github.issue_opened',
      params: { repo: 'area-team/area' },
      next: 'node_1',
    },
    node_1: {
      kind: 'condition',
      ref: null,
      params: {
        join: 'OR',
        rules: [
          { key: 'trigger.title', operator: 'contains', value: 'bug' },
          { key: 'trigger.assignee', operator: 'exists' },
        ],
      },
      then: 'node_2',
      else: null,
    },
    node_2: reaction('node_3'),
    node_3: reaction('node_4'),
    node_4: reaction('node_5'),
    node_5: reaction('node_6'),
    node_6: reaction(null),
  },
});

describe('workflowGraph', () => {
  test('accepts a trigger, five reactions and a condition', () => {
    expect(workflowGraph.safeParse(graph()).success).toBe(true);
  });

  test('sets no maximum on the number of reactions', () => {
    const g = graph();
    for (let i = 7; i < 507; i++) g.nodes[`node_${i}`] = reaction(null);
    g.nextNodeId = 507;
    expect(workflowGraph.safeParse(g).success).toBe(true);
  });

  test.each([
    ['unknown kind', (g: Loose) => (g.nodes.node_2!.kind = 'loop')],
    ['bad id', (g: Loose) => (g.nodes.step_2 = reaction(null))],
    ['missing nextNodeId', (g: Loose) => delete g.nextNodeId],
    ['unknown field', (g: Loose) => (g.nodes.node_2!.extra = 1)],
    ['condition without then', (g: Loose) => delete g.nodes.node_1!.then],
    ['condition without else', (g: Loose) => delete g.nodes.node_1!.else],
  ])('rejects %s', (_, mutate) => {
    const g = graph();
    mutate(g);
    expect(workflowGraph.safeParse(g).success).toBe(false);
  });

  test('accepts null then and else', () => {
    const g = graph();
    g.nodes.node_1 = { ...g.nodes.node_1, then: null, else: null };
    expect(workflowGraph.safeParse(g).success).toBe(true);
  });
});
