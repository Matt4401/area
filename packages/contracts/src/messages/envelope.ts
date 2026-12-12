import { z } from 'zod';

/**
 * Every broker message is an envelope around a typed payload (ADR-0008).
 * The pattern a message travels on is `<type>.v<version>`, so a v2 can share a
 * queue with v1 during a migration.
 */
export function envelope<const T extends string, const V extends number, P extends z.ZodType>(
  type: T,
  version: V,
  payload: P,
) {
  return z.strictObject({
    /** Unique per message; the outbox row id when published from an outbox. */
    id: z.uuid(),
    type: z.literal(type),
    version: z.literal(version),
    occurredAt: z.iso.datetime(),
    payload,
  });
}

/** Data a node publishes or receives: any JSON value, keyed by name. */
export const keyValues = z.record(z.string().min(1), z.json());
export type KeyValues = z.infer<typeof keyValues>;
