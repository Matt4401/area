import { describe, expect, test } from 'vitest';
import { evaluateCondition } from './condition.js';
import type { Rule } from './graph.js';

const ctx = {
  trigger: {
    title: 'a bug',
    n: 7,
    labels: ['bug'],
    none: null,
    blank: '',
    list: [],
    obj: {},
    url: 'a bug',
  },
};
const run = (join: 'AND' | 'OR', ...rules: Rule[]) => evaluateCondition({ join, rules }, ctx);
const rule = (key: string, operator: Rule['operator'], value?: Rule['value']): Rule => ({
  key,
  operator,
  value,
});
const branch = (r: ReturnType<typeof run>) => (r.ok ? r.branch : r.error.code);

// operator, a rule that matches, a rule that does not
const cases: [Rule['operator'], Rule, Rule][] = [
  ['eq', rule('trigger.n', 'eq', 7), rule('trigger.n', 'eq', 8)],
  ['neq', rule('trigger.n', 'neq', 8), rule('trigger.n', 'neq', 7)],
  ['contains', rule('trigger.title', 'contains', 'bug'), rule('trigger.title', 'contains', 'x')],
  [
    'starts_with',
    rule('trigger.title', 'starts_with', 'a '),
    rule('trigger.title', 'starts_with', 'bug'),
  ],
  ['gt', rule('trigger.n', 'gt', 6), rule('trigger.n', 'gt', 7)],
  ['gte', rule('trigger.n', 'gte', 7), rule('trigger.n', 'gte', 8)],
  ['lt', rule('trigger.n', 'lt', 8), rule('trigger.n', 'lt', 7)],
  ['lte', rule('trigger.n', 'lte', 7), rule('trigger.n', 'lte', 6)],
  ['is_null', rule('trigger.none', 'is_null'), rule('trigger.n', 'is_null')],
  ['not_null', rule('trigger.n', 'not_null'), rule('trigger.none', 'not_null')],
  ['empty', rule('trigger.blank', 'empty'), rule('trigger.title', 'empty')],
  ['not_empty', rule('trigger.title', 'not_empty'), rule('trigger.list', 'not_empty')],
];

describe.each(cases)('%s', (_op, yes, no) => {
  test('AND', () => {
    expect(branch(run('AND', yes, yes))).toBe('then');
    expect(branch(run('AND', yes, no))).toBe('else');
  });
  test('OR', () => {
    expect(branch(run('OR', no, yes))).toBe('then');
    expect(branch(run('OR', no, no))).toBe('else');
  });
});

describe('evaluateCondition', () => {
  test('the decision lists every rule, even after the outcome is known', () => {
    const r = run('OR', rule('trigger.n', 'eq', 7), rule('trigger.title', 'contains', 'x'));
    expect(r).toMatchObject({
      ok: true,
      decision: {
        join: 'OR',
        branch: 'then',
        rules: [
          { key: 'trigger.n', value: 7, actual: 7, matched: true },
          { key: 'trigger.title', value: 'x', actual: 'a bug', matched: false },
        ],
      },
    });
  });

  test('absent and null keys: null-tolerant operators read them as null', () => {
    expect(branch(run('AND', rule('trigger.gone', 'is_null'), rule('trigger.gone', 'empty')))).toBe(
      'then',
    );
    expect(branch(run('AND', rule('trigger.none', 'is_null'), rule('trigger.none', 'empty')))).toBe(
      'then',
    );
    expect(branch(run('AND', rule('trigger.gone', 'not_empty')))).toBe('else');
    expect(run('AND', rule('trigger.gone', 'eq', 1))).toMatchObject({
      ok: false,
      error: { code: 'missing_key', missing: [{ node: 'trigger', key: 'gone' }] },
    });
  });

  test('strict types: a mismatch fails with the rule and its actual value in the decision', () => {
    const r = run('OR', rule('trigger.n', 'eq', 7), rule('trigger.title', 'gt', 5));
    expect(r).toMatchObject({
      ok: false,
      error: { code: 'type_mismatch', rules: [1] },
      decision: { rules: [{ matched: true }, { actual: 'a bug', error: 'type_mismatch' }] },
    });
    expect(r.decision.branch).toBeNull();
    for (const bad of [
      rule('trigger.n', 'contains', 'x'),
      rule('trigger.none', 'gt', 1),
      rule('trigger.labels', 'eq', 'bug'),
      rule('trigger.title', 'starts_with', 5),
    ])
      expect(branch(run('AND', bad))).toBe('type_mismatch');
    // no coercion: other types are simply not equal, and a number is never empty
    for (const no of [
      rule('trigger.n', 'eq', '7'),
      rule('trigger.none', 'eq', 'x'),
      rule('trigger.n', 'empty'),
    ])
      expect(branch(run('AND', no))).toBe('else');
    expect(branch(run('AND', rule('trigger.labels', 'contains', 'bug')))).toBe('then');
  });

  test('a rule value can hold a reference', () => {
    expect(branch(run('AND', rule('trigger.title', 'eq', '{{ trigger.url }}')))).toBe('then');
    expect(branch(run('AND', rule('trigger.title', 'eq', '{{ trigger.gone }}')))).toBe(
      'missing_key',
    );
  });
});
