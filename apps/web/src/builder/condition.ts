import {
  unaryOperators,
  type OutputDescriptor,
  type Rule,
  type WorkflowGraph,
} from '@area/contracts';
import { clone } from './graph';

/**
 * Rules of a condition (#250, ADR-0022): `key` (a reference path such as
 * `trigger.title`) + `operator` + `value`, joined by one `AND` or `OR`. No
 * expression language and no nesting: the editor only offers what the model allows.
 */

export type KeyType = OutputDescriptor['type'];
export type Operator = Rule['operator'];
export interface ConditionParams {
  join: 'AND' | 'OR';
  rules: Rule[];
}

/** The operators that make sense for a key's type, most useful first. */
export const OPERATORS: Record<KeyType, Operator[]> = {
  string: ['contains', 'eq', 'neq', 'starts_with', 'empty', 'not_empty', 'is_null', 'not_null'],
  number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'is_null', 'not_null'],
  boolean: ['eq', 'neq', 'is_null', 'not_null'],
  datetime: ['eq', 'neq', 'is_null', 'not_null'],
};

const COMPARES_NUMBERS = new Set<Operator>(['gt', 'gte', 'lt', 'lte']);

/** Whether the operator takes no value (the contract refuses one). */
export const isUnary = (operator: Operator): boolean => unaryOperators.includes(operator);

/** The type a rule's value must have, or `undefined` for a unary operator (no value). */
export function valueType(
  operator: Operator,
  key: KeyType,
): 'string' | 'number' | 'boolean' | undefined {
  if (isUnary(operator)) return undefined;
  if (COMPARES_NUMBERS.has(operator) || key === 'number') return 'number';
  if (key === 'boolean') return 'boolean';
  return 'string';
}

/** Why a rule's value does not fit its key and operator, or `undefined` when it does. */
export function valueProblem(
  rule: Rule,
  key: KeyType | undefined,
): 'number' | 'boolean' | 'string' | undefined {
  if (!key) return undefined;
  const expected = valueType(rule.operator, key);
  if (!expected) return undefined;
  return typeof rule.value === expected ? undefined : expected;
}

/** Keeps a rule valid after its key or operator changed: allowed operator, value of the right type. */
export function fit(rule: Rule, key: KeyType): Rule {
  const operator = OPERATORS[key].includes(rule.operator) ? rule.operator : OPERATORS[key][0]!;
  const expected = valueType(operator, key);
  if (!expected) return { key: rule.key, operator };
  if (typeof rule.value === expected) return { ...rule, operator };
  const value =
    expected === 'number'
      ? Number.isFinite(Number(rule.value)) && rule.value !== ''
        ? Number(rule.value)
        : 0
      : expected === 'boolean'
        ? rule.value === true || rule.value === 'true'
        : rule.value === undefined
          ? ''
          : String(rule.value);
  return { key: rule.key, operator, value };
}

/** Replaces the rules and join of a condition node. */
export function setCondition(
  graph: WorkflowGraph,
  id: string,
  params: ConditionParams,
): WorkflowGraph {
  const next = clone(graph);
  const node = next.nodes[id];
  if (node?.kind === 'condition') node.params = clone(params);
  return next;
}
