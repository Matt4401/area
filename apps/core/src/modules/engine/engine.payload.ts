import type { Payload } from '@area/contracts';

// Safety net next to the catalogue's `sensitive` keys (ADR-0024): a key containing one of these
// is never stored. Substring match, so `access_token` and `clientSecret` are caught too.
const DENYLIST = ['token', 'authorization', 'secret', 'password', 'api_key', 'apikey', 'cookie'];
export const REDACTED = '[redacted]';

/** Copy of `value` where every denied or `sensitive` key, at any depth, holds `[redacted]`. */
export function redact(value: unknown, sensitive: ReadonlySet<string> = new Set()): unknown {
  if (Array.isArray(value)) return value.map((item) => redact(item, sensitive));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => {
      const lower = key.toLowerCase();
      const hidden = sensitive.has(key) || DENYLIST.some((word) => lower.includes(word));
      return [key, hidden ? REDACTED : redact(item, sensitive)];
    }),
  );
}

/**
 * The stored copy of a value: redacted, then kept whole or, above `maxBytes` of JSON, reduced to
 * its size. The live run keeps the full value; only this copy is cut.
 */
export function toPayload(
  value: unknown,
  sensitive: ReadonlySet<string>,
  maxBytes: number,
): Payload {
  const clean = redact(value, sensitive);
  const sizeBytes = Buffer.byteLength(JSON.stringify(clean) ?? 'null');
  return sizeBytes > maxBytes
    ? { truncated: true, sizeBytes }
    : { value: clean as Payload['value'], truncated: false, sizeBytes };
}

/** Copy of `value` without the keys `redact` replaced: a stored copy must never feed a node. */
export function dropRedacted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(dropRedacted);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, item]) => item !== REDACTED)
      .map(([key, item]) => [key, dropRedacted(item)]),
  );
}
