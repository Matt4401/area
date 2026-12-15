import { validateStructure, type WorkflowGraph } from '@area/contracts';
import { describe, expect, it } from 'vitest';
import type { NodeDescriptor } from '@area/contracts';
import {
  changeRef,
  connect,
  disconnect,
  emptyGraph,
  insert,
  remove,
  setParam,
  setTrigger,
  type EditResult,
} from '../builder/graph';
import { copy, paste } from '../builder/clipboard';
import { fit, OPERATORS, valueProblem } from '../builder/condition';
import { earlierNodes, insertAt, removeAt, segments } from '../builder/mapping';
import {
  defaultsOf,
  fromLocalInput,
  splitDuration,
  toLocalInput,
  toNumber,
} from '../builder/params';
import { placesOf, tidyLayout, toFlow } from '../builder/flow';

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

describe('builder parameter edits', () => {
  it('sets and clears one parameter without touching the input graph', () => {
    const before = chain();
    const set = setParam(before, 'node_1', 'label', 'bug');
    expect(set.nodes.node_1).toMatchObject({ params: { label: 'bug' } });
    expect(before.nodes.node_1).toMatchObject({ params: {} });
    expect(setParam(set, 'node_1', 'label', undefined).nodes.node_1).toMatchObject({ params: {} });
  });

  it('changes the node of a step in place and drops its old parameters', () => {
    const graph = changeRef(setParam(chain(), 'node_1', 'label', 'bug'), 'node_1', 'discord.send', {
      text: 'hi',
    });
    expect(graph.nodes.node_1).toEqual({
      kind: 'reaction',
      ref: 'discord.send',
      params: { text: 'hi' },
      next: 'node_2',
    });
    const trigger = changeRef(chain(), 'trigger', 'timer.every', {});
    expect(trigger.nodes.trigger).toMatchObject({ ref: 'timer.every', next: 'node_1' });
  });

  it('starts a node with its declared defaults and a required switch off', () => {
    const descriptor = {
      id: 'x.y',
      label: { en: 'Y' },
      description: { en: 'Y' },
      outputs: [],
      params: [
        { key: 'text', type: 'string', label: { en: 'T' }, default: 'hello' },
        { key: 'loud', type: 'boolean', label: { en: 'L' } },
        { key: 'quiet', type: 'boolean', label: { en: 'Q' }, required: false },
        { key: 'every', type: 'duration', label: { en: 'E' }, default: 3600 },
      ],
    } as NodeDescriptor;
    expect(defaultsOf(descriptor)).toEqual({ text: 'hello', loud: false, every: 3600 });
  });

  it('shows a duration in the largest whole unit', () => {
    expect(splitDuration(7200)).toEqual({ amount: 2, unit: 'hours' });
    expect(splitDuration(5400)).toEqual({ amount: 90, unit: 'minutes' });
    expect(splitDuration(86_400 * 3)).toEqual({ amount: 3, unit: 'days' });
    expect(splitDuration(45)).toEqual({ amount: 45, unit: 'seconds' });
    expect(splitDuration(0)).toEqual({ amount: 0, unit: 'seconds' });
  });

  it('reads field text back to stored values', () => {
    expect(toNumber('')).toBeUndefined();
    expect(toNumber('4.5')).toBe(4.5);
    expect(fromLocalInput('')).toBeUndefined();
    const iso = fromLocalInput('2026-12-24T18:30')!;
    expect(toLocalInput(iso)).toBe('2026-12-24T18:30');
  });
});

describe('builder data mapping', () => {
  it('splits a text into plain parts and references, skipping a literal {{', () => {
    expect(segments('Hi {{ trigger.title }}! \\{{ x }}')).toEqual([
      { kind: 'text', text: 'Hi ' },
      { kind: 'reference', reference: 'trigger.title', start: 3, end: 22 },
      { kind: 'text', text: '! \\{{ x }}' },
    ]);
  });

  it('offers only the nodes before a step on its own branch', () => {
    // trigger → node_1 → condition node_3 (then node_2, else node_4)
    let graph = chain();
    graph = graphOf(insert(graph, { from: 'node_1', branch: 'next' }, { kind: 'condition' }));
    graph = graphOf(
      insert(graph, { from: 'node_3', branch: 'else' }, { kind: 'reaction', ref: 'x.y' }),
    );
    expect(earlierNodes(graph, 'node_2')).toEqual(['trigger', 'node_1']);
    expect(earlierNodes(graph, 'node_4')).toEqual(['trigger', 'node_1']);
    expect(earlierNodes(graph, 'trigger')).toEqual([]);
  });

  it('inserts at the caret, replacing a {{ just typed, and removes one reference', () => {
    expect(insertAt('Hi {{', 5, '{{ trigger.title }}')).toEqual({
      text: 'Hi {{ trigger.title }}',
      caret: 22,
    });
    expect(insertAt('Hi !', 3, '{{ a.b }}').text).toBe('Hi {{ a.b }}!');
    expect(removeAt('a {{ x.y }} b {{ x.y }}', 14)).toBe('a {{ x.y }} b ');
  });
});

describe('builder condition rules', () => {
  it('keeps a rule valid when its data changes type', () => {
    expect(fit({ key: 'a.b', operator: 'contains', value: '12' }, 'number')).toEqual({
      key: 'a.b',
      operator: 'eq',
      value: 12,
    });
    expect(fit({ key: 'a.b', operator: 'gt', value: 3 }, 'string')).toEqual({
      key: 'a.b',
      operator: 'contains',
      value: '3',
    });
    expect(fit({ key: 'a.b', operator: 'not_null', value: 'x' }, 'boolean')).toEqual({
      key: 'a.b',
      operator: 'not_null',
    });
    expect(OPERATORS.boolean).not.toContain('gt');
  });

  it('says which type a value must have', () => {
    expect(valueProblem({ key: 'a.b', operator: 'gt', value: '5' }, 'string')).toBe('number');
    expect(valueProblem({ key: 'a.b', operator: 'eq', value: 'yes' }, 'boolean')).toBe('boolean');
    expect(
      valueProblem({ key: 'a.b', operator: 'contains', value: 'x' }, 'string'),
    ).toBeUndefined();
    expect(valueProblem({ key: 'a.b', operator: 'not_null' }, 'number')).toBeUndefined();
  });
});

describe('builder wires', () => {
  it('unlinks into a draft whose loose steps are still drawn, and links them back', () => {
    const loose = graphOf(disconnect(chain(), { from: 'trigger', branch: 'next' }));
    expect(loose.nodes.trigger).toMatchObject({ next: null });
    expect(validateStructure(loose).map((e) => e.code)).toContain('orphan');
    const flow = toFlow(loose);
    const y = (id: string) => flow.nodes.find((n) => n.id === id)!.position.y;
    expect(y('node_1')).toBeGreaterThan(y('trigger'));
    expect(flow.nodes.some((n) => n.id === 'node_2')).toBe(true);

    const back = graphOf(connect(loose, { from: 'trigger', branch: 'next' }, 'node_1'));
    expect(validateStructure(back)).toEqual([]);
  });

  it('still refuses a wire that merges or loops', () => {
    // node_2 already has a way in (node_1): pointing the trigger at it merges.
    expect(connect(chain(), { from: 'trigger', branch: 'next' }, 'node_2')).toEqual({
      refused: 'merge',
    });
    const loose = graphOf(disconnect(chain(), { from: 'node_1', branch: 'next' }));
    expect(connect(loose, { from: 'node_2', branch: 'next' }, 'node_2')).toEqual({
      refused: 'cycle',
    });
  });
});

describe('copy and paste (#252)', () => {
  /** trigger → node_1 (uses the trigger) → node_2 (uses node_1 and the trigger). */
  const source = (): WorkflowGraph => ({
    nodes: {
      trigger: { kind: 'trigger', ref: 'github.issue_opened', params: {}, next: 'node_1' },
      node_1: {
        kind: 'reaction',
        ref: 'github.create_issue',
        params: { title: 'Copy of {{ trigger.title }}' },
        next: 'node_2',
      },
      node_2: {
        kind: 'reaction',
        ref: 'discord.send_message',
        params: { content: 'See {{node_1.url}} by {{ trigger.author }}, \\{{ node_1.url }}' },
        next: null,
      },
    },
    nextNodeId: 3,
  });

  it('pastes a chain with new ids, its wires, and references moved to the copies', () => {
    const graph = source();
    const clip = copy(graph, ['node_2', 'node_1', 'trigger'])!;
    expect(clip.steps.map(([id]) => id)).toEqual(['node_1', 'node_2']);
    const result = paste(graph, clip, { from: 'node_2', branch: 'next' });
    const pasted = graphOf(result);
    expect(result.ids).toEqual(['node_3', 'node_4']);
    expect(pasted.nextNodeId).toBe(5);
    expect(pasted.nodes.node_2).toMatchObject({ next: 'node_3' });
    expect(pasted.nodes.node_3).toMatchObject({
      next: 'node_4',
      params: { title: 'Copy of {{ trigger.title }}' },
    });
    // node_1 was copied: its reference follows; the trigger was not; the escaped one is text.
    expect(pasted.nodes.node_4).toMatchObject({
      next: null,
      params: { content: 'See {{node_3.url}} by {{ trigger.author }}, \\{{ node_1.url }}' },
    });
    expect(validateStructure(pasted)).toEqual([]);
    // The original is left alone.
    expect(graph).toEqual(source());
  });

  it('pastes steps that were apart one after the other, before what followed the slot', () => {
    const graph = source();
    const pasted = graphOf(
      paste(graph, copy(graph, ['node_2'])!, { from: 'trigger', branch: 'next' }),
    );
    expect(pasted.nodes.trigger).toMatchObject({ next: 'node_3' });
    expect(pasted.nodes.node_3).toMatchObject({ next: 'node_1' });
    // Outside the copy, node_1 is still the one it points to.
    expect(pasted.nodes.node_3).toMatchObject({
      params: { content: expect.stringContaining('{{node_1.url}}') },
    });
  });

  it('moves the rule keys of a copied condition and refuses a second condition', () => {
    let graph = source();
    const withCondition = insert(graph, { from: 'node_1', branch: 'next' }, { kind: 'condition' });
    graph = graphOf(withCondition);
    const id = withCondition.id!;
    const cond = graph.nodes[id]!;
    if (cond.kind === 'condition')
      cond.params.rules = [{ key: 'node_1.url', operator: 'not_null' }];
    const clip = copy(graph, ['node_1', id])!;
    expect(paste(graph, clip, { from: 'node_2', branch: 'next' })).toEqual({
      refused: 'second_condition',
    });
    const alone = graphOf(paste(source(), clip, { from: 'node_2', branch: 'next' }));
    expect(alone.nodes.node_4).toMatchObject({
      kind: 'condition',
      params: { rules: [{ key: 'node_3.url', operator: 'not_null' }] },
    });
  });
});

describe('builder layout (#253)', () => {
  /** trigger → node_1 → condition node_3 (then node_4, else node_5), node_2 unlinked. */
  const branched = (): WorkflowGraph => ({
    nodes: {
      trigger: { kind: 'trigger', ref: 'a.b', params: {}, next: 'node_1' },
      node_1: { kind: 'reaction', ref: 'a.c', params: {}, next: 'node_3' },
      node_2: { kind: 'reaction', ref: 'a.c', params: {}, next: null },
      node_3: {
        kind: 'condition',
        ref: null,
        params: { join: 'AND', rules: [] },
        then: 'node_4',
        else: 'node_5',
      },
      node_4: { kind: 'reaction', ref: 'a.c', params: {}, next: null },
      node_5: { kind: 'reaction', ref: 'a.c', params: {}, next: null },
    },
    nextNodeId: 6,
  });
  const box = (id: string, place: { x: number; y: number }) =>
    id.startsWith('add:') ? { ...place, w: 32, h: 32 } : { ...place, w: 224, h: 108 };

  it('lays out a workflow without positions with no overlap, then above else, loose steps below', () => {
    const places = placesOf(branched());
    const boxes = [...places].map(([id, place]) => box(id, place));
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1))
        expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(
          false,
        );
    const at = (id: string) => places.get(id)!;
    expect(at('node_1').x).toBeGreaterThan(at('trigger').x);
    expect(at('node_4').y).toBeLessThan(at('node_5').y);
    const main = ['trigger', 'node_1', 'node_3', 'node_4', 'node_5'];
    expect(at('node_2').y).toBeGreaterThan(Math.max(...main.map((id) => at(id).y)));
  });

  it('draws saved places, and places a step without one next to its moved parent', () => {
    const graph = branched();
    const tidy = placesOf(graph);
    const layout = { trigger: { x: 0, y: 0 }, node_1: { x: 900, y: 600 }, node_9: { x: 1, y: 1 } };
    const places = placesOf(graph, layout);
    expect(places.get('node_1')).toEqual({ x: 900, y: 600 });
    // node_3 has no saved place: it keeps its tidy offset from node_1.
    const offset = (map: Map<string, { x: number; y: number }>, id: string, from: string) => ({
      x: map.get(id)!.x - map.get(from)!.x,
      y: map.get(id)!.y - map.get(from)!.y,
    });
    expect(offset(places, 'node_3', 'node_1')).toEqual(offset(tidy, 'node_3', 'node_1'));
    expect(offset(places, 'add:node_4:next', 'node_4')).toEqual(
      offset(tidy, 'add:node_4:next', 'node_4'),
    );
    expect(places.has('node_9')).toBe(false);
    expect(toFlow(graph, layout).nodes.find((n) => n.id === 'node_1')!.position).toEqual({
      x: 900,
      y: 600,
    });
  });

  it('tidies up to a whole number place for every step and none for add buttons', () => {
    const layout = tidyLayout(branched());
    expect(Object.keys(layout).sort()).toEqual(Object.keys(branched().nodes).sort());
    for (const { x, y } of Object.values(layout)) {
      expect(Number.isInteger(x)).toBe(true);
      expect(Number.isInteger(y)).toBe(true);
    }
    expect(placesOf(branched(), layout).get('node_5')).toEqual(layout.node_5);
  });
});
