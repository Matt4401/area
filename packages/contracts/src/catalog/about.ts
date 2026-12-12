import { z } from 'zod';
import { checkService, serviceFields } from './manifest.js';

export * from './manifest.js';

/**
 * A service in about.json: its manifest, with the icon replaced by the URL
 * core serves it at, and its availability (ADR-0020).
 */
export const aboutService = z
  .strictObject({
    ...serviceFields,
    /** Sanitized icon served by core, or null when the manifest has none. */
    iconUrl: z.string().startsWith('/api/').nullable(),
    /** False when the connector missed three heartbeat intervals. */
    available: z.boolean(),
    /** Last manifest or heartbeat received. */
    lastSeenAt: z.iso.datetime(),
  })
  .superRefine(checkService);
export type AboutService = z.infer<typeof aboutService>;

/** `GET /api/about.json`: every Service, Action and REAction the clients may offer. */
export const aboutJson = z.strictObject({
  schemaVersion: z.literal(1),
  generatedAt: z.iso.datetime(),
  /** Sorted by `name`. */
  services: z.array(aboutService),
});
export type AboutJson = z.infer<typeof aboutJson>;
