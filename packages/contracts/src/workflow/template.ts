/** `{{ node.key }}` and `{{ str(node.key) }}` templates of ADR-0022, shared by validation and runtime. */

export type InvalidCode = 'invalid_reference' | 'unknown_function';

export type Segment =
  | string
  | { path: string; fn?: 'str' }
  /** A `{{` or `}}` that is not a valid reference; `invalid` is what was written between the braces. */
  | { invalid: string; code: InvalidCode };

const PATH = '[^\\s(){}.]+\\.[^\\s(){}]+'; // node.key
const REFERENCE = new RegExp(`^(?:(\\w+)\\(\\s*(${PATH})\\s*\\)|(${PATH}))$`);

/**
 * `\\` is a backslash, `\{{` a literal `{{` and `\}}` a literal `}}`. An unclosed `{{`, a stray
 * `}}` or a malformed reference is invalid; a function other than `str` is `unknown_function`.
 * Never evaluates anything.
 */
export function parseTemplate(text: string): Segment[] {
  const segments: Segment[] = [];
  let last = 0;
  const push = (to: number) => {
    if (to > last) segments.push(text.slice(last, to));
  };
  for (const match of text.matchAll(/\\\\|\\\{\{|\\\}\}|\{\{\s*([^{}]*?)\s*\}\}|\{\{|\}\}/g)) {
    push(match.index);
    last = match.index + match[0].length;
    if (match[0].startsWith('\\')) segments.push(match[0].slice(1));
    else {
      const raw = match[1] ?? match[0];
      const parts = REFERENCE.exec(raw);
      if (!parts) segments.push({ invalid: raw, code: 'invalid_reference' });
      else if (parts[1] && parts[1] !== 'str')
        segments.push({ invalid: raw, code: 'unknown_function' });
      else segments.push(parts[1] ? { path: parts[2]!, fn: 'str' } : { path: parts[3]! });
    }
  }
  push(text.length);
  return segments;
}

/** Splits `node.key` at the first dot; `key` is empty when there is none. */
export const splitPath = (path: string): [node: string, key: string] => {
  const dot = path.indexOf('.');
  return dot < 0 ? [path, ''] : [path.slice(0, dot), path.slice(dot + 1)];
};
