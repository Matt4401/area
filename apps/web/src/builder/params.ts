import type { NodeDescriptor } from '@area/contracts';
import type { Params } from './graph';

/**
 * Values of the parameter form (#248), between what the fields show and what
 * the graph stores (ADR-0022): an empty field is no value, a duration is
 * stored in seconds, a date and time in ISO 8601.
 */

/** The values a new node starts with: the declared defaults, `false` for a required switch. */
export function defaultsOf(descriptor: NodeDescriptor): Params {
  const params: Params = {};
  for (const param of descriptor.params) {
    if ('default' in param && param.default !== undefined) params[param.key] = param.default;
    else if (param.type === 'boolean' && param.required !== false) params[param.key] = false;
  }
  return params;
}

export const DURATION_UNITS = [
  ['days', 86_400],
  ['hours', 3_600],
  ['minutes', 60],
  ['seconds', 1],
] as const;
export type DurationUnit = (typeof DURATION_UNITS)[number][0];

export const secondsIn = (unit: DurationUnit): number =>
  DURATION_UNITS.find(([name]) => name === unit)![1];

/** The largest unit that shows a duration as a whole number: 7200 → 2 hours. */
export function splitDuration(seconds: number): { amount: number; unit: DurationUnit } {
  const [unit, size] =
    DURATION_UNITS.find(([, size]) => seconds !== 0 && seconds % size === 0) ?? DURATION_UNITS[3];
  return { amount: seconds / size, unit };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** An ISO date and time as a `datetime-local` field shows it, in the user's time zone. */
export function toLocalInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/** What a `datetime-local` field holds, back to ISO 8601 in UTC; `undefined` when empty. */
export function fromLocalInput(local: string): string | undefined {
  if (!local) return undefined;
  const date = new Date(local);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** A text the user typed in a number field: `undefined` when empty, the number otherwise. */
export function toNumber(text: string): number | undefined {
  if (text.trim() === '') return undefined;
  const n = Number(text);
  return Number.isFinite(n) ? n : undefined;
}
