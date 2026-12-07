import { z } from 'zod';

// Placeholder broker message; real ones come with the messaging epic.
export const pingMessage = z.object({
  schemaVersion: z.literal(1),
  id: z.uuid(),
  sentAt: z.iso.datetime(),
});
export type PingMessage = z.infer<typeof pingMessage>;
