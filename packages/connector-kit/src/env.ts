import { HEARTBEAT_INTERVAL_MS } from '@area/contracts';
import { z } from 'zod';

/**
 * Variables every connector needs. A connector adds its database's variables
 * and its own keys with `.extend()`:
 *
 * ```ts
 * export const env = connectorBaseEnv.extend({ ...dbEnv('CONNECTOR_GITHUB'), GITHUB_APP_ID: z.string() });
 * ```
 *
 * So each connector has its own schema and never reads another service's variables.
 */
export const connectorBaseEnv = z.object({
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('production'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'log', 'debug', 'verbose']).default('log'),
  /** How often the connector tells core it is alive (ADR-0020). Keep core's timeout at 3x. */
  HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(1_000).default(HEARTBEAT_INTERVAL_MS),
});

/** Any connector schema: the base, extended. */
export type ConnectorEnvSchema = z.ZodObject<z.ZodRawShape & (typeof connectorBaseEnv)['shape']>;
