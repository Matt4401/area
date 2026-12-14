import { describe, expect, test } from 'vitest';
import { substitute } from './substitute.js';

const ctx = {
  trigger: {
    title: 'a {{ node_1.x }} b',
    n: 42,
    none: null,
    labels: ['bug', 'ui'],
    code: '${process.exit()}',
  },
  node_1: { x: 'X' },
};
const ok = (params: unknown) => {
  const r = substitute(params, ctx);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};

describe('substitute', () => {
  test('a substituted value holding template syntax or code stays plain data', () => {
    expect(ok({ t: '[{{ trigger.title }}]', c: '{{ trigger.code }}' })).toEqual({
      t: '[a {{ node_1.x }} b]',
      c: '${process.exit()}',
    });
  });

  test('a lone reference keeps its type, str() and surrounding text render it', () => {
    expect(ok({ a: '{{ trigger.n }}', b: '{{ str(trigger.n) }}', c: '#{{trigger.n}}' })).toEqual({
      a: 42,
      b: '42',
      c: '#42',
    });
    expect(ok(['{{ trigger.labels }}', 'l={{ trigger.labels }}', '{{ trigger.none }}!'])).toEqual([
      ['bug', 'ui'],
      'l=["bug","ui"]',
      '!',
    ]);
  });

  test('walks nested strings only; keys, numbers and booleans are untouched', () => {
    expect(ok({ '{{ node_1.x }}': [{ v: '{{ node_1.x }}', n: 1, b: true }] })).toEqual({
      '{{ node_1.x }}': [{ v: 'X', n: 1, b: true }],
    });
  });

  test('\\{{ and \\}} are literal braces, \\\\ is a backslash', () => {
    expect(ok('\\{{ node_1.x \\}} {{ node_1.x }}')).toBe('{{ node_1.x }} X');
    expect(ok('\\\\{{ node_1.x }} C:\\dir')).toBe('\\X C:\\dir');
  });

  test('every missing declared key is reported with its node and key', () => {
    expect(
      substitute({ a: '{{ trigger.nope }}', b: '{{ ghost.k }} {{ trigger.nope }}' }, ctx),
    ).toEqual({
      ok: false,
      error: {
        code: 'missing_key',
        missing: [
          { node: 'trigger', key: 'nope' },
          { node: 'ghost', key: 'k' },
        ],
      },
    });
    expect(substitute('{{ constructor.name }}', ctx).ok).toBe(false); // no prototype lookups
  });

  test('a malformed reference or an unknown function is refused', () => {
    for (const bad of ['{{ x }}', '{{', '}}', '{{ str(str(trigger.n)) }}'])
      expect(substitute(bad, ctx)).toMatchObject({
        ok: false,
        error: { code: 'invalid_reference' },
      });
    expect(substitute('{{ upper(trigger.n) }}', ctx)).toMatchObject({
      ok: false,
      error: { code: 'unknown_function' },
    });
  });
});
