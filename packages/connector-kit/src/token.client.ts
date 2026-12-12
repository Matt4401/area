import { Inject, Injectable } from '@nestjs/common';
import type { ConnectorManifest } from '@area/contracts';
import { CORE_QUEUES, MessageFailure, MessagingClient } from '@area/messaging';
import { CONNECTOR_MANIFEST } from './manifest.token.ts';

/**
 * Asks `credentials` for a user's access token at the moment the connector
 * acts (ADR-0008, token RPC). The token is never stored nor put in a message:
 * use it for the call, then drop it.
 */
@Injectable()
export class TokenClient {
  constructor(
    private readonly messaging: MessagingClient,
    @Inject(CONNECTOR_MANIFEST) private readonly manifest: ConnectorManifest,
  ) {}

  /**
   * Rejects with a `MessageFailure`: retryable when the refresh failed or
   * `credentials` did not answer in time, permanent when the user never
   * connected this service or revoked it.
   */
  async forUser(userId: string): Promise<string> {
    let reply;
    try {
      reply = await this.messaging.request(
        CORE_QUEUES.credentials,
        {
          id: crypto.randomUUID(),
          type: 'token.request',
          version: 1,
          occurredAt: new Date().toISOString(),
          payload: { userId, service: this.manifest.name },
        },
        'token.reply.v1',
      );
    } catch (err) {
      throw new MessageFailure('token_unavailable', 'credentials did not answer', {
        retryable: true,
        cause: err,
      });
    }
    if (reply.payload.status === 'ok') return reply.payload.accessToken;
    throw new MessageFailure(`token_${reply.payload.code}`, `no token: ${reply.payload.code}`, {
      retryable: reply.payload.code === 'refresh_failed',
    });
  }
}
