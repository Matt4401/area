import type { BrokerEnvPrefix } from './env.ts';

export interface MessagingOptions {
  /** Reads `<envPrefix>_BROKER_URL` (see `brokerEnv`). */
  readonly envPrefix: BrokerEnvPrefix;
  /** Retry queues per work queue; must match `broker-bootstrap`. Default 3. */
  readonly retries?: number;
  /** How long `request()` waits for a reply, in ms. Default 5000. */
  readonly requestTimeoutMs?: number;
  /** How long `publish()` waits for the broker's confirm, in ms. Default 10000. */
  readonly publishTimeoutMs?: number;
}

export const MESSAGING_OPTIONS = Symbol('MESSAGING_OPTIONS');
