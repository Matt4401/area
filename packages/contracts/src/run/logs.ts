/**
 * Debug log lines of a node (#230). An attempt started with `debug` records them; a normal
 * attempt records none. Lines are capped, and scrubbed of anything shaped like a credential
 * before they are stored or sent, on top of the key redaction of payloads (ADR-0024).
 */

/** Longest stored line; a longer one is cut and ends with `…`. */
export const LOG_LINE_MAX = 500;
/** Most lines a node keeps; later ones are dropped, after one line saying so. */
export const NODE_LOG_LINES_MAX = 100;
/** Most lines one connector result may carry. */
export const JOB_LOG_LINES_MAX = 50;

const PATTERNS: [RegExp, string][] = [
  // An Authorization value: `Bearer abc`, `Bot abc`, `Basic abc`.
  [/\b(Bearer|Bot|Basic|token)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [redacted]'],
  // A query or form parameter whose name says it is a secret.
  [
    /\b([A-Za-z_]*(?:token|secret|password|api_?key|signature)[A-Za-z_]*)=[^&\s"']+/gi,
    '$1=[redacted]',
  ],
  // A JSON or object field whose name says it is a secret.
  [
    /("?[A-Za-z_]*(?:token|secret|password|authorization|api_?key|cookie)[A-Za-z_]*"?\s*:\s*)"[^"]*"/gi,
    '$1"[redacted]"',
  ],
  // A JSON Web Token.
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g, '[redacted]'],
];

/** The line with every credential-shaped part replaced by `[redacted]`, cut to `LOG_LINE_MAX`. */
export function scrubLogLine(line: string): string {
  const clean = PATTERNS.reduce((text, [pattern, by]) => text.replace(pattern, by), line);
  return clean.length > LOG_LINE_MAX ? `${clean.slice(0, LOG_LINE_MAX - 1)}…` : clean;
}

/** `lines` appended to `existing`, scrubbed, within `NODE_LOG_LINES_MAX`. */
export function appendLogLines(existing: readonly string[], lines: readonly string[]): string[] {
  const room = NODE_LOG_LINES_MAX - existing.length;
  if (room <= 0 || lines.length === 0) return [...existing];
  const kept = lines.slice(0, lines.length > room ? room - 1 : room).map(scrubLogLine);
  if (lines.length > room) kept.push(`${lines.length - room + 1} more lines dropped`);
  return [...existing, ...kept];
}
