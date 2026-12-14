import { validateStructure, type WorkflowGraph } from '@area/contracts';
import { describe, expect, it } from 'vitest';
import { connect, emptyGraph, insert, remove, setTrigger, type EditResult } from '../builder/graph';
import { toFlow } from '../builder/flow';

const graphOf = (result: EditResult): WorkflowGraph => {
  if ('refused' in result) throw new Error(`refused: ${result.refused}`);
  return result.graph;
};

/** trigger → node_1 → node_2, with a condition node_3 inserted on demand. */
const chain = () => {
  let graph = setTrigger(emptyGraph(), 'github.issue_opened');
  graph = graphOf(
    insert(
      graph,
      { from: 'trigger', branch: 'next' },
      { kind: 'reaction', ref: 'github.add_label' },
    ),
  );
  graph = graphOf(
    insert(graph, { from: 'node_1', branch: 'next' }, { kind: 'reaction', ref: 'discord.send' }),
  );
  return graph;
};

describe('builder graph edits', () => {
  it('inserts between two steps and keeps the chain valid', () => {
    const graph = graphOf(
      insert(
        chain(),
        { from: 'trigger', branch: 'next' },
        { kind: 'reaction', ref: 'discord.send' },
      ),
    );
    expect(graph.nodes.trigger).toMatchObject({ next: 'node_3' });
    expect(graph.nodes.node_3).toMatchObject({ kind: 'reaction', next: 'node_1', params: {} });
    expect(graph.nextNodeId).toBe(4);
    expect(validateStructure(graph)).toEqual([]);
  });

  it('puts what followed a new condition in its then branch', () => {
    const graph = graphOf(
      insert(chain(), { from: 'node_1', branch: 'next' }, { kind: 'condition' }),
    );
    expect(graph.nodes.node_3).toMatchObject({
      kind: 'condition',
      ref: null,
      params: { join: 'AND', rules: [] },
      then: 'node_2',
      else: null,
    });
  });

  it('refuses a second condition, also inside a branch', () => {
    const one = graphOf(insert(chain(), { from: 'node_1', branch: 'next' }, { kind: 'condition' }));
    expect(insert(one, { from: 'node_3', branch: 'else' }, { kind: 'condition' })).toMatchObject({
      refused: 'second_condition',
    });
  });

  it('refuses a wire that merges branches, loops or leads back to the trigger', () => {
    let graph = graphOf(insert(chain(), { from: 'node_1', branch: 'next' }, { kind: 'condition' }));
    graph = graphOf(
      insert(graph, { from: 'node_3', branch: 'else' }, { kind: 'reaction', ref: 'discord.send' }),
    );
    // node_4 (else) → node_2 (then): two ways into node_2.
    expect(connect(graph, { from: 'node_4', branch: 'next' }, 'node_2')).toEqual({
      refused: 'merge',
    });
    expect(connect(chain(), { from: 'node_2', branch: 'next' }, 'node_1')).toMatchObject({
      refused: expect.stringMatching(/merge|cycle/),
    });
    expect(connect(chain(), { from: 'node_2', branch: 'next' }, 'trigger')).toEqual({
      refused: 'trigger_target',
    });
  });

  it('removes a step and joins its neighbours, never reusing its id', () => {
    const graph = graphOf(remove(chain(), 'node_1'));
    expect(graph.nodes.trigger).toMatchObject({ next: 'node_2' });
    expect(graph.nodes.node_1).toBeUndefined();
    const again = graphOf(
      insert(graph, { from: 'node_2', branch: 'next' }, { kind: 'reaction', ref: 'discord.send' }),
    );
    expect(Object.keys(again.nodes)).toContain('node_3');
  });

  it('keeps the trigger, and a condition whose two branches are in use', () => {
    expect(remove(chain(), 'trigger')).toEqual({ refused: 'trigger_delete' });
    let graph = graphOf(insert(chain(), { from: 'node_1', branch: 'next' }, { kind: 'condition' }));
    graph = graphOf(
      insert(graph, { from: 'node_3', branch: 'else' }, { kind: 'reaction', ref: 'x.y' }),
    );
    expect(remove(graph, 'node_3')).toEqual({ refused: 'condition_branches' });
  });

  it('changing the trigger keeps what follows it', () => {
    const graph = setTrigger(chain(), 'discord.message_posted');
    expect(graph.nodes.trigger).toEqual({
      kind: 'trigger',
      ref: 'discord.message_posted',
      params: {},
      next: 'node_1',
    });
  });
});

describe('builder flow', () => {
  it('draws an empty workflow as one "add a trigger" slot', () => {
    expect(toFlow(emptyGraph())).toEqual({
      nodes: [expect.objectContaining({ type: 'add', data: { slot: null } })],
      edges: [],
    });
  });

  it('draws every pointer as a wire and every open end as an add button', () => {
    let graph = graphOf(insert(chain(), { from: 'node_1', branch: 'next' }, { kind: 'condition' }));
    graph = graphOf(
      insert(graph, { from: 'node_3', branch: 'else' }, { kind: 'reaction', ref: 'x.y' }),
    );
    const flow = toFlow(graph);
    expect(
      flow.nodes
        .filter((n) => n.type === 'step')
        .map((n) => n.id)
        .sort(),
    ).toEqual(['node_1', 'node_2', 'node_3', 'node_4', 'trigger'].sort());
    expect(
      flow.nodes
        .filter((n) => n.type === 'add')
        .map((n) => n.id)
        .sort(),
    ).toEqual(['add:node_2:next', 'add:node_4:next']);
    expect(flow.edges.find((e) => e.id === 'node_3:else')).toMatchObject({
      target: 'node_4',
      sourceHandle: 'else',
    });
    // The else branch sits on its own row.
    const y = (id: string) => flow.nodes.find((n) => n.id === id)!.position.y;
    expect(y('node_4')).toBeGreaterThan(y('node_2'));
  });
});
