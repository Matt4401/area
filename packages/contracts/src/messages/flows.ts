import { z } from 'zod';
import { connectorManifest, serviceFields } from '../catalog/about.js';
import { envelope, keyValues } from './envelope.js';
import { JOB_LOG_LINES_MAX, LOG_LINE_MAX } from '../run/logs.js';

// The six MVP message flows (apps/docs/src/mvp.md#message-flows, ADR-0008).
// Payloads are strict: an unknown field is a validation error, which keeps
// fields such as an access token out of every persisted message. Only the
// token reply carries one, and it travels over direct reply-to, never stored.

const id = z.uuid();
/** Identifier of an Action or a REAction, e.g. `github.issue_opened`. */
const capability = z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/);
/** A reaction node of a workflow graph (#104). */
const nodeId = z.string().regex(/^node_\d+$/);
/** A re-run adds an attempt to the run; a retry adds a try to the attempt (ADR-0024). */
const attempt = z.int().min(1);
const tryNumber = z.int().min(1);

/** connector → catalog, at every startup. */
export const manifestV1 = envelope('manifest', 1, connectorManifest);

/** A connector's heartbeat interval by default; three missed make it unavailable (ADR-0020). */
export const HEARTBEAT_INTERVAL_MS = 30_000;
export const UNAVAILABLE_AFTER_MS = 3 * HEARTBEAT_INTERVAL_MS;

/** connector → catalog, every heartbeat interval: it is alive. */
export const connectorHeartbeatV1 = envelope(
  'connector.heartbeat',
  1,
  z.strictObject({ name: serviceFields.name, version: serviceFields.version }),
);

/**
 * scheduler → connector: poll one trigger now. The cursor stays in the connector's database.
 * A tick past `expiresAt` is dropped unpolled, and a failed poll is neither retried nor
 * dead-lettered: the next tick replaces it (ADR-0025).
 */
export const pollTickV1 = envelope(
  'poll.tick',
  1,
  z.strictObject({
    triggerId: id,
    userId: id,
    action: capability,
    params: keyValues,
    /**
     * When the trigger was last enabled or changed. Nothing created before it fires, and a newer
     * value than the connector's resets its cursor (ADR-0025).
     */
    enabledAt: z.iso.datetime(),
    /**
     * About one interval after publishing. Checked by the connector, not set as a broker TTL: an
     * expired message would be dead-lettered by the work queue's policy (ADR-0008).
     */
    expiresAt: z.iso.datetime(),
  }),
);

/** connector → engine: a new occurrence of a trigger's Action, deduplicated by `eventKey`. */
export const eventDetectedV1 = envelope(
  'event.detected',
  1,
  z.strictObject({
    triggerId: id,
    eventKey: z.string().min(1),
    data: keyValues,
  }),
);

/** engine → connector: run one REAction. `runId + attempt + nodeId` is its idempotency key. */
export const reactionJobV1 = envelope(
  'reaction.job',
  1,
  z.strictObject({
    runId: id,
    attempt,
    try: tryNumber,
    nodeId,
    userId: id,
    reaction: capability,
    params: keyValues,
    /** The attempt records debug logs: the connector returns its lines in the result (#230). */
    debug: z.boolean().optional(),
  }),
);

/** Why a job failed: a short code and message only, no stack trace (ADR-0008). */
export const jobError = z.strictObject({
  code: z.string().regex(/^[a-z][a-z0-9_]*$/),
  message: z.string().max(500),
  retryable: z.boolean(),
});

/** When the connector began a try and how long it took, so the engine records `tries[]` (ADR-0024). */
const timing = { startedAt: z.iso.datetime(), durationMs: z.int().min(0) };
/** Debug lines of a `debug` job, already scrubbed by the connector; absent otherwise (#230). */
const logs = { logs: z.array(z.string().max(LOG_LINE_MAX)).max(JOB_LOG_LINES_MAX).optional() };

/** connector → engine: outcome of one try of a reaction job. */
export const jobResultV1 = envelope(
  'job.result',
  1,
  z.discriminatedUnion('status', [
    z.strictObject({
      runId: id,
      attempt,
      try: tryNumber,
      nodeId,
      ...timing,
      ...logs,
      status: z.literal('succeeded'),
      data: keyValues,
    }),
    z.strictObject({
      runId: id,
      attempt,
      try: tryNumber,
      nodeId,
      ...timing,
      ...logs,
      status: z.literal('failed'),
      error: jobError,
    }),
  ]),
);

/** connector → credentials (RPC): a short-lived access token for this user and service. */
export const tokenRequestV1 = envelope(
  'token.request',
  1,
  z.strictObject({
    userId: id,
    service: z.string().regex(/^[a-z][a-z0-9-]*$/),
  }),
);

/** credentials → connector: the RPC reply. Never persisted: direct reply-to only. */
export const tokenReplyV1 = envelope(
  'token.reply',
  1,
  z.discriminatedUnion('status', [
    z.strictObject({
      status: z.literal('ok'),
      accessToken: z.string().min(1),
      expiresAt: z.iso.datetime(),
    }),
    z.strictObject({
      status: z.literal('error'),
      code: z.enum(['not_connected', 'refresh_failed', 'revoked']),
    }),
  ]),
);

/** A choice of a dynamic `select` parameter (#170). */
export const paramOption = z.strictObject({
  value: z.string().min(1).max(500),
  label: z.string().min(1).max(200),
});
export type ParamOption = z.infer<typeof paramOption>;
/** Most options one reply may carry. */
export const MAX_PARAM_OPTIONS = 1000;
const paramKey = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/);

/**
 * core → connector (RPC, on `connector.<name>`): the options of a dynamic parameter for this
 * user, given the values of the parameters it depends on. Answered over direct reply-to.
 */
export const optionsRequestV1 = envelope(
  'options.request',
  1,
  z.strictObject({
    userId: id,
    node: capability,
    param: paramKey,
    values: z.record(paramKey, z.string().max(500)),
  }),
);

/** connector → core: the options, or why there are none. Never persisted. */
export const optionsReplyV1 = envelope(
  'options.reply',
  1,
  z.discriminatedUnion('status', [
    z.strictObject({
      status: z.literal('ok'),
      options: z.array(paramOption).max(MAX_PARAM_OPTIONS),
    }),
    z.strictObject({
      status: z.literal('error'),
      /** The user never connected the service, must reconnect it, or the service failed. */
      code: z.enum(['not_connected', 'revoked', 'unavailable']),
    }),
  ]),
);

/**
 * connector → credentials: the provider refused this user's access token (HTTP 401). Carries no
 * token. Credentials forces a refresh: a grant the provider still honours stays connected, a gone
 * one becomes `revoked` and the user must reconnect (ADR-0025, #307).
 */
export const credentialRejectedV1 = envelope(
  'credential.rejected',
  1,
  z.strictObject({
    userId: id,
    service: z.string().regex(/^[a-z][a-z0-9-]*$/),
  }),
);
