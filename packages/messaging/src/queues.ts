// Queue names and headers shared with infra/rabbitmq/bootstrap.sh (ADR-0008).

/** Retry queue `n` (1-based) of a work queue; its TTL dead-letters back to it. */
export const retryQueue = (queue: string, n: number) => `${queue}.retry.${n}`;
/** Dead-letter queue of a work queue. */
export const deadLetterQueue = (queue: string) => `${queue}.dlq`;

/** Retries already made for a message (absent on its first delivery). */
export const ATTEMPT_HEADER = 'x-area-attempt';
/** Why a message was dead-lettered: a short code and message, never a stack trace. */
export const ERROR_CODE_HEADER = 'x-area-error-code';
export const ERROR_MESSAGE_HEADER = 'x-area-error-message';
/**
 * Original publisher of a message a service moved to a retry or dead-letter
 * queue. Trusted only when the message itself was published by that service:
 * see `MessagingClient.publisherOf`.
 */
export const PUBLISHER_HEADER = 'x-area-publisher';
/** Work queue a dead letter came from. */
export const QUEUE_HEADER = 'x-area-queue';

/** Number of retry queues `broker-bootstrap` declares by default (BROKER_RETRY_DELAYS_MS). */
export const DEFAULT_RETRIES = 3;

/**
 * Nest transport id of the server consuming `queue`: handlers declared for a
 * queue are registered on that queue's server only.
 */
export const queueTransport = (queue: string) => Symbol.for(`area.messaging.queue:${queue}`);
/** The work queue of a connector (ADR-0008): poll ticks and reaction jobs for it. */
export const connectorQueue = (name: string) => `connector.${name}`;

/** Broker user of core (ADR-0008): the only one connectors take requests from. */
export const CORE_BROKER_USER = 'core';

/** Queues of core the connectors publish to. */
export const CORE_QUEUES = {
  catalog: 'core.catalog',
  engine: 'core.engine',
  credentials: 'core.credentials',
} as const;
