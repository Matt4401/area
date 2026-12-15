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
    ...dbEnv('SCHEDULER'),
    ...dbEnv('ENGINE'),
    // ADR-0008: one broker user for core, one queue per consuming module.
    ...brokerEnv('CORE'),
    /** Backoff before each retry of a reaction job: one delay per retry, as in broker-bootstrap (ADR-0024). */
    BROKER_RETRY_DELAYS_MS: z
      .string()
      .default('1000 5000 25000')
      .transform((list) => list.trim().split(/\s+/).map(Number))
      .pipe(z.array(z.int().min(1)).min(1)),
    /** A connector not heard from this long is unavailable: three heartbeat intervals (ADR-0020). */
    CATALOG_UNAVAILABLE_AFTER_MS: z.coerce.number().int().min(1_000).default(UNAVAILABLE_AFTER_MS),
    /** A stored run value above this many bytes of JSON is kept as its size only (ADR-0024). */
    RUN_VALUE_MAX_BYTES: z.coerce.number().int().min(1_024).default(65_536),
    /** Run payloads (input, output, logs, trigger) are purged this many days after the run ends (ADR-0024). */
    RUN_PAYLOAD_RETENTION_DAYS: z.coerce.number().int().min(1).default(14),
    /** A run and its node results are deleted this many days after it ends (ADR-0024). */
    RUN_RETENTION_DAYS: z.coerce.number().int().min(1).default(90),
    ...identityEnv,
    ...credentialsEnv,
  })
  .refine((env) => env.RUN_PAYLOAD_RETENTION_DAYS <= env.RUN_RETENTION_DAYS, {
    message: 'RUN_PAYLOAD_RETENTION_DAYS must not exceed RUN_RETENTION_DAYS',
    path: ['RUN_PAYLOAD_RETENTION_DAYS'],
  })
  .refine((env) => !env.GOOGLE_CLIENT_ID === !env.GOOGLE_CLIENT_SECRET, {
    message: 'Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither',
    path: ['GOOGLE_CLIENT_SECRET'],
  })
  .refine((env) => !env.SMTP_USER === !env.SMTP_PASSWORD, {
    message: 'Set both SMTP_USER and SMTP_PASSWORD, or neither',
    path: ['SMTP_PASSWORD'],
  });
