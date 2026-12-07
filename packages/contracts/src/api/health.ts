import { z } from 'zod';

// Placeholder API response; real DTOs come with the API epic.
export const healthResponse = z.object({ status: z.enum(['ok', 'degraded']) });
export type HealthResponse = z.infer<typeof healthResponse>;
