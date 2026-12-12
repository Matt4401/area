import { dbEnv } from '@area/db';
import { brokerEnv } from '@area/messaging';
import { z } from 'zod';

export const coreEnv = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  // One database per stateful module (ADR-0004); core refuses to start without its URL.
  ...dbEnv('IDENTITY'),
  ...dbEnv('CREDENTIALS'),
  ...dbEnv('WORKFLOW'),
  ...dbEnv('CATALOG'),
  ...dbEnv('ENGINE'),
  // ADR-0008: one broker user for core, one queue per consuming module.
  ...brokerEnv('CORE'),
});
