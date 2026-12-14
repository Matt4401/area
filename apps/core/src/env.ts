import { UNAVAILABLE_AFTER_MS } from '@area/contracts';
import { dbEnv } from '@area/db';
import { brokerEnv } from '@area/messaging';
import { z } from 'zod';
import { credentialsEnv } from '#modules/credentials/credentials.env.ts';
import { identityEnv } from '#modules/identity/identity.env.ts';

export const coreEnv = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    // One database per stateful module (ADR-0004); core refuses to start without its URL.
    ...dbEnv('IDENTITY'),
    ...dbEnv('CREDENTIALS'),
    ...dbEnv('WORKFLOW'),
    ...dbEnv('CATALOG'),
    ...dbEnv('ENGINE'),
    // ADR-0008: one broker user for core, one queue per consuming module.
    ...brokerEnv('CORE'),
    /** A connector not heard from this long is unavailable: three heartbeat intervals (ADR-0020). */
    CATALOG_UNAVAILABLE_AFTER_MS: z.coerce.number().int().min(1_000).default(UNAVAILABLE_AFTER_MS),
    /** A stored run value above this many bytes of JSON is kept as its size only (ADR-0024). */
    RUN_VALUE_MAX_BYTES: z.coerce.number().int().min(1_024).default(65_536),
    ...identityEnv,
    ...credentialsEnv,
  })
  .refine((env) => !env.GOOGLE_CLIENT_ID === !env.GOOGLE_CLIENT_SECRET, {
    message: 'Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither',
    path: ['GOOGLE_CLIENT_SECRET'],
  })
  .refine((env) => !env.SMTP_USER === !env.SMTP_PASSWORD, {
    message: 'Set both SMTP_USER and SMTP_PASSWORD, or neither',
    path: ['SMTP_PASSWORD'],
  });
