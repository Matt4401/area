import { describe, expect, test } from 'vitest';
import { workflowGraph, type WorkflowGraph } from './graph.js';
import { validateReferences } from './references.js';

const outputs = (...keys: string[]) =>
  keys.map((key) => ({ key, type: 'string' as const, label: { en: key } }));
const catalogue = {
  'github.issue_opened': outputs('title', 'url'),
  'discord.send_message': outputs('messageId'),
};

// trigger -> node_1 (condition) -> then: node_2 -> node_3, else: node_4
const graph = (params: Record<string, unknown> = {}, rules: unknown[] = []) =>
  workflowGraph.parse({
    nextNodeId: 5,
    nodes: {
      trigger: { kind: 'trigger', ref: 'github.issue_opened', params: {}, next: 'node_1' },
      node_1: {
        kind: 'condition',
        ref: null,
        params: { join: 'AND', rules },
        then: 'node_2',
        else: 'node_4',
      },
      node_2: { kind: 'reaction', ref: 'discord.send_message', params, next: 'node_3' },
      node_3: { kind: 'reaction', ref: 'discord.send_message', params: {}, next: null },
      node_4: { kind: 'reaction', ref: 'discord.send_message', params: {}, next: null },
    },
  }) as WorkflowGraph;
const codes = (g: WorkflowGraph) => validateReferences(g, catalogue).map((e) => e.code);

describe('validateReferences', () => {
  test('str() wraps a reference; other functions are refused', () => {
    expect(validateReferences(graph({ a: '{{ str(trigger.title) }}' }), catalogue)).toEqual([]);
    expect(codes(graph({ a: '{{ upper(trigger.title) }}' }))).toEqual(['unknown_function']);
    expect(codes(graph({ a: '{{ str(trigger.nope) }}' }))).toEqual(['unknown_key']);
  });

  test('accepts references to declared keys of earlier nodes, nested and in rules', () => {
    const g = graph(
      { a: 'hi {{ trigger.title }}', b: ['{{trigger.url}}', { c: '{{ trigger.title }}' }] },
      [{ key: 'trigger.title', operator: 'eq', value: '{{ trigger.url }}' }],
    );
    expect(validateReferences(g, catalogue)).toEqual([]);
  });

  test('refuses an undeclared key', () => {
    expect(codes(graph({ a: '{{ trigger.nope }}' }))).toEqual(['unknown_key']);
  });

  test('refuses a condition as a source', () => {
    expect(codes(graph({ a: '{{ node_1.x }}' }))).toEqual(['condition_source']);
  });

  test('refuses a source whose node is not in the catalogue, once per reference', () => {
    const rest = { 'discord.send_message': catalogue['discord.send_message'] };
    const found = validateReferences(graph({ a: '{{ trigger.title }} {{ trigger.url }}' }), rest);
    expect(found.map((e) => e.code)).toEqual(['unknown_ref', 'unknown_ref']);
  });

  test('refuses malformed references, unclosed braces included', () => {
    expect(codes(graph({ a: '{{ trigger }} {{ }} {{ trigger.title' }))).toEqual([
      'invalid_reference',
      'invalid_reference',
      'invalid_reference',
    ]);
  });

  test('skips an escaped brace pair', () => {
    expect(codes(graph({ a: 'literal \\{{ nope \\}} and {{ trigger.title }}' }))).toEqual([]);
    expect(codes(graph({ a: '\\\\{{ nope.x }}' }))).toEqual(['unknown_node']);
    expect(codes(graph({ a: 'stray }}' }))).toEqual(['invalid_reference']);
  });

  test('refuses an unknown node id', () => {
    expect(codes(graph({ a: '{{ node_9.title }}' }))).toEqual(['unknown_node']);
  });

  test('refuses a later node, itself and the other branch', () => {
    expect(codes(graph({ a: '{{ node_3.messageId }}' }))).toEqual(['not_earlier']);
    expect(codes(graph({ a: '{{ node_2.messageId }}' }))).toEqual(['not_earlier']);
    expect(codes(graph({ a: '{{ node_4.messageId }}' }))).toEqual(['not_earlier']);
  });

  test('checks rule keys and values', () => {
    const g = graph({}, [
      { key: 'node_2.messageId', operator: 'not_null' },
      { key: 'trigger.title', operator: 'eq', value: '{{ x }}' },
    ]);
    expect(codes(g)).toEqual(['not_earlier', 'invalid_reference']);
  });

  test('names the node and the reference', () => {
    const [error] = validateReferences(graph({ a: '{{ trigger.nope }}' }), catalogue);
    expect(error).toMatchObject({ nodeId: 'node_2', reference: 'trigger.nope' });
    expect(error!.message).toContain('node_2');
    expect(error!.message).toContain('trigger.nope');
  });
});
