import { Inject, Injectable, Logger } from '@nestjs/common';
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
  private readonly logger = new Logger('TokenClient');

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

  /**
   * Tells `credentials` the provider answered 401 with this user's token, so it checks the grant
   * and marks the connection `revoked` if it is gone (#307). Published directly: a lost report is
   * sent again by the next 401. Never throws, and carries no token.
   */
  async reportRejected(userId: string): Promise<void> {
    try {
      await this.messaging.publish(CORE_QUEUES.credentials, {
        id: crypto.randomUUID(),
        type: 'credential.rejected',
        version: 1,
        occurredAt: new Date().toISOString(),
        payload: { userId, service: this.manifest.name },
      });
    } catch (err) {
      this.logger.warn(`could not report a rejected token: ${(err as Error).message}`);
    }
  }
}
