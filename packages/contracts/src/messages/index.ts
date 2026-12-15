import type { z } from 'zod';
import {
  connectorHeartbeatV1,
  credentialRejectedV1,
  eventDetectedV1,
  jobResultV1,
  manifestV1,
  optionsReplyV1,
  optionsRequestV1,
  pollTickV1,
  reactionJobV1,
  tokenReplyV1,
  tokenRequestV1,
} from './flows.js';

export * from './envelope.js';
export * from './flows.js';

/** Every message, by the pattern it travels on (`<type>.v<version>`). */
export const messages = {
  'manifest.v1': manifestV1,
  'connector.heartbeat.v1': connectorHeartbeatV1,
  'poll.tick.v1': pollTickV1,
  'event.detected.v1': eventDetectedV1,
  'reaction.job.v1': reactionJobV1,
  'job.result.v1': jobResultV1,
  'token.request.v1': tokenRequestV1,
  'token.reply.v1': tokenReplyV1,
  'options.request.v1': optionsRequestV1,
  'options.reply.v1': optionsReplyV1,
  'credential.rejected.v1': credentialRejectedV1,
} as const;

export type MessagePattern = keyof typeof messages;
export type Message<P extends MessagePattern> = z.infer<(typeof messages)[P]>;

export type ParsedMessage<P extends MessagePattern> =
  | { ok: true; message: Message<P> }
  | { ok: false; reason: 'unknown_pattern' }
  | { ok: false; reason: 'invalid'; issues: z.core.$ZodIssue[] };

export const isMessagePattern = (pattern: string): pattern is MessagePattern =>
  Object.hasOwn(messages, pattern);

/**
 * Validates a received message against its pattern. Consumers send an
 * `unknown_pattern` or `invalid` result to the dead-letter queue at once:
 * retrying cannot fix it (ADR-0008).
 */
export function parseMessage<P extends MessagePattern>(pattern: P, raw: unknown): ParsedMessage<P>;
export function parseMessage(pattern: string, raw: unknown): ParsedMessage<MessagePattern>;
export function parseMessage(pattern: string, raw: unknown): ParsedMessage<MessagePattern> {
  if (!isMessagePattern(pattern)) return { ok: false, reason: 'unknown_pattern' };
  const result = messages[pattern].safeParse(raw);
  return result.success
    ? { ok: true, message: result.data as Message<MessagePattern> }
    : { ok: false, reason: 'invalid', issues: result.error.issues };
}
