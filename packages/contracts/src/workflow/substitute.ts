import { parseTemplate, splitPath, type InvalidCode } from './template.js';

/** What the engine knows at run time: the output of each node that ran, by node id then key. */
export type RunContext = Record<string, Record<string, unknown>>;

export interface MissingKey {
  node: string;
  key: string;
}

export type SubstituteError =
  { code: 'missing_key'; missing: MissingKey[] } | { code: InvalidCode; reference: string };

export type SubstituteResult = { ok: true; value: unknown } | { ok: false; error: SubstituteError };

/** A key is present when the node published it, even as `null`. */
export const lookup = (context: RunContext, path: string) => {
  const [node, key] = splitPath(path);
  const outputs = Object.hasOwn(context, node) ? context[node]! : {};
  return Object.hasOwn(outputs, key) && outputs[key] !== undefined
    ? { found: true as const, value: outputs[key] }
    : { found: false as const, node, key };
};

/** Text form of a value: `null` is empty, scalars use `String`, arrays and objects are JSON. */
export const render = (value: unknown): string =>
  value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);

/**
 * Replaces every reference in the strings of `params` (any depth; keys and non-strings are left
 * alone). A string that is exactly one reference keeps the native type of the value, `str()`
 * forces text, a reference inside longer text renders as text. Substituted values are built
 * into the result and never parsed again, so they stay plain data.
 */
export function substitute(params: unknown, context: RunContext): SubstituteResult {
  const missing: MissingKey[] = [];
  let invalid: { code: InvalidCode; reference: string } | undefined;

  const text = (input: string): unknown => {
    const whole = parseTemplate(input.trim());
    const segments =
      whole.length === 1 && typeof whole[0] !== 'string' ? whole : parseTemplate(input);
    const parts = segments.map((segment) => {
      if (typeof segment === 'string') return segment;
      if ('invalid' in segment)
        return void (invalid ??= { code: segment.code, reference: segment.invalid });
      const found = lookup(context, segment.path);
      if (!found.found) {
        if (!missing.some((m) => m.node === found.node && m.key === found.key))
          missing.push({ node: found.node, key: found.key });
        return;
      }
      return segments.length === 1 && !segment.fn ? { native: found.value } : render(found.value);
    });
    const only = parts[0];
    return parts.length === 1 && only !== null && typeof only === 'object'
      ? (only as { native: unknown }).native
      : parts.join('');
  };

  const walk = (value: unknown): unknown =>
    typeof value === 'string'
      ? text(value)
      : Array.isArray(value)
        ? value.map(walk)
        : value && typeof value === 'object'
          ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]))
          : value;

  const result = walk(params);
  if (missing.length) return { ok: false, error: { code: 'missing_key', missing } };
  if (invalid) return { ok: false, error: invalid };
  return { ok: true, value: result };
}
