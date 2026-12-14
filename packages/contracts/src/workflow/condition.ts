import type { Decision } from '../run/node-result.js';
import type { Rule } from './graph.js';
import { lookup, substitute, type MissingKey, type RunContext } from './substitute.js';

export interface ConditionParams {
  join: 'AND' | 'OR';
  rules: Rule[];
}

export type { Decision };
type Line = Decision['rules'][number];

export type ConditionError =
  | { code: 'missing_key'; missing: MissingKey[] }
  /** Indexes into `rules` of the rules that compare incompatible types. */
  | { code: 'type_mismatch'; rules: number[] };

export type ConditionResult =
  | { ok: true; branch: 'then' | 'else'; decision: Decision }
  | { ok: false; error: ConditionError; decision: Decision };

const MISMATCH = Symbol('type_mismatch');
const isStr = (v: unknown): v is string => typeof v === 'string';
const isObject = (v: unknown) => !!v && typeof v === 'object';
const isEmpty = (v: unknown) =>
  v === null || v === '' || (isObject(v) && !Object.keys(v as object).length);

/** Strict, no coercion: operands of the wrong type are a mismatch, never a quiet `false`. */
function compare(operator: Rule['operator'], a: unknown, e: unknown): boolean | typeof MISMATCH {
  switch (operator) {
    case 'is_null':
      return a === null;
    case 'not_null':
      return a !== null;
    case 'empty':
    case 'not_empty':
      return isEmpty(a) === (operator === 'empty');
    case 'eq':
    case 'neq':
      // different scalar types are simply not equal; only arrays and objects cannot be compared
      return isObject(a) || isObject(e) ? MISMATCH : (a === e) === (operator === 'eq');
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte':
      if (typeof a !== 'number' || typeof e !== 'number' || !isFinite(a) || !isFinite(e))
        return MISMATCH;
      return operator === 'gt'
        ? a > e
        : operator === 'gte'
          ? a >= e
          : operator === 'lt'
            ? a < e
            : a <= e;
    case 'starts_with':
      return isStr(a) && isStr(e) ? a.startsWith(e) : MISMATCH;
    case 'contains':
      if (isStr(a) && isStr(e)) return a.includes(e);
      return Array.isArray(a) && !isObject(e) ? a.includes(e) : MISMATCH;
  }
}

/** Operators that read a missing key as `null` instead of failing. */
const toleratesAbsence = new Set<Rule['operator']>(['is_null', 'not_null', 'empty', 'not_empty']);

/**
 * Evaluates every rule (no short-circuit, so the decision always lists them all). Any missing
 * key or type mismatch fails the node, whatever the other rules say.
 */
export function evaluateCondition(params: ConditionParams, context: RunContext): ConditionResult {
  const missing: MissingKey[] = [];
  const mismatched: number[] = [];
  const rules = params.rules.map((rule, index): Line => {
    const line: Line = { key: rule.key, operator: rule.operator, matched: false };
    const found = lookup(context, rule.key);
    if (found.found) line.actual = found.value as Line['actual'];
    else if (toleratesAbsence.has(rule.operator)) line.actual = null;

    const expected = substitute(rule.value, context); // a rule value may hold a reference
    if (expected.ok) {
      if (rule.value !== undefined) line.value = expected.value as Line['value'];
    } else if (expected.error.code === 'missing_key') missing.push(...expected.error.missing);

    if (!found.found && !toleratesAbsence.has(rule.operator))
      missing.push({ node: found.node, key: found.key });
    if (!expected.ok && expected.error.code !== 'missing_key') {
      mismatched.push(index); // the validator refuses these at save time; never guess at run time
      return { ...line, error: 'type_mismatch' };
    }
    if (!expected.ok || line.actual === undefined) return { ...line, error: 'missing_key' };

    const result = compare(rule.operator, line.actual, line.value);
    if (result === MISMATCH) {
      mismatched.push(index);
      return { ...line, error: 'type_mismatch' };
    }
    return { ...line, matched: result };
  });

  const decision: Decision = { join: params.join, rules, branch: null };
  if (missing.length) return { ok: false, error: { code: 'missing_key', missing }, decision };
  if (mismatched.length)
    return { ok: false, error: { code: 'type_mismatch', rules: mismatched }, decision };
  const hit = params.join === 'AND' ? rules.every((r) => r.matched) : rules.some((r) => r.matched);
  const branch = hit ? 'then' : 'else';
  return { ok: true, branch, decision: { ...decision, branch } };
}
