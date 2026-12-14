import { Controller, Logger } from '@nestjs/common';
import { Ctx, Payload, type RmqContext } from '@nestjs/microservices';
import type { Message } from '@area/contracts';
import { CORE_QUEUES, MessagingClient, OnRequest } from '@area/messaging';
import { TokenIssuer, type TokenReply } from './token-issuer.ts';

/** Broker user of a service's connector (ADR-0008). */
const connectorUser = (service: string) => `connector-${service}`;

/**
 * Token RPC of the connectors (ADR-0008, ADR-0023). The reply travels over direct reply-to and
 * is never stored nor logged.
 */
@Controller()
export class CredentialsConsumer {
  private readonly logger = new Logger('Credentials');

  constructor(
    private readonly issuer: TokenIssuer,
    private readonly messaging: MessagingClient,
  ) {}

  @OnRequest(CORE_QUEUES.credentials, 'token.request.v1')
  async onTokenRequest(
    @Payload() message: Message<'token.request.v1'>,
    @Ctx() ctx: RmqContext,
  ): Promise<Message<'token.reply.v1'>> {
    const { userId, service } = message.payload;
    // Only connector-x gets tokens for service x, as RabbitMQ verified it (like the catalog).
    const publisher = this.messaging.publisherOf(ctx.getMessage());
    if (publisher !== connectorUser(service)) {
      this.logger.warn(`${publisher ?? 'an unknown publisher'} asked for a ${service} token`);
      return reply({ status: 'error', code: 'not_connected' });
    }
    return reply(await this.issuer.issue(userId, service));
  }
}

const reply = (payload: TokenReply): Message<'token.reply.v1'> => ({
  id: crypto.randomUUID(),
  type: 'token.reply',
  version: 1,
  occurredAt: new Date().toISOString(),
  payload,
});
