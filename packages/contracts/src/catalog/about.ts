import { z } from 'zod';

// Placeholder about.json shape; real one comes with the catalogue epic.
export const connectorManifest = z.object({
  schemaVersion: z.literal(1),
  name: z.string().min(1),
  actions: z.array(z.string()),
  reactions: z.array(z.string()),
});
export type ConnectorManifest = z.infer<typeof connectorManifest>;

export const aboutJson = z.object({
  schemaVersion: z.literal(1),
  services: z.array(connectorManifest),
});
export type AboutJson = z.infer<typeof aboutJson>;
