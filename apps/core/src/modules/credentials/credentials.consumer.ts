import { Controller } from '@nestjs/common';
import type { Message } from '@area/contracts';
import { CORE_QUEUES, OnRequest } from '@area/messaging';

/**
 * Token RPC of the connectors (ADR-0008). No service account can be connected
 * yet, so every request gets `not_connected`; the reply travels over direct
 * reply-to and is never stored.
 */
@Controller()
export class CredentialsConsumer {
  @OnRequest(CORE_QUEUES.credentials, 'token.request.v1')
  onTokenRequest(): Message<'token.reply.v1'> {
    return {
      id: crypto.randomUUID(),
      type: 'token.reply',
      version: 1,
      occurredAt: new Date().toISOString(),
      payload: { status: 'error', code: 'not_connected' },
    };
  }
}
