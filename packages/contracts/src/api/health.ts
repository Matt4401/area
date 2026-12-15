import { z } from 'zod';

/** `GET /api/ping`: liveness. The Android client reads it to recognise an AREA server. */
export const healthResponse = z.object({ status: z.enum(['ok', 'degraded']) });
export type HealthResponse = z.infer<typeof healthResponse>;

/**
 * One dependency in a readiness check (SYS-HEALTH). Only safe fields: `message` is a fixed
 * word chosen by the indicator, never the error of a driver or a library (it can name a host,
 * a user or a database). The real error goes to the service's log.
 */
export const healthIndicator = z.object({
  status: z.enum(['up', 'degraded', 'down']),
  /** How long the check took, in ms. */
  responseTime: z.number().int().nonnegative().optional(),
  /** The result comes from the indicator's cache (e.g. Google OIDC). */
  cachedResponse: z.literal(true).optional(),
  /** Set when down or degraded, e.g. `unreachable`. */
  message: z.string().optional(),
  /** An optional dependency: `false` when it is not configured, so it is not checked. */
  configured: z.boolean().optional(),
  /** Scheduler: how many cron jobs are registered. */
  jobs: z.number().int().nonnegative().optional(),
});
export type HealthIndicator = z.infer<typeof healthIndicator>;

const healthIndicators = z.record(z.string(), healthIndicator);

/**
 * `GET /api/health` (core) and `GET /health` (connectors): readiness, in the
 * `@nestjs/terminus` format. 200 with `ok`, or `degraded` when only an optional dependency
 * fails; 503 with `error` when a required one is down, `shutting_down` while stopping.
 */
export const healthCheckResponse = z.object({
  status: z.enum(['ok', 'degraded', 'error', 'shutting_down']),
  /** The dependencies that are up or degraded. */
  info: healthIndicators.optional(),
  /** The dependencies that are down. */
  error: healthIndicators.optional(),
  /** Every dependency. */
  details: healthIndicators,
});
export type HealthCheckResponse = z.infer<typeof healthCheckResponse>;
