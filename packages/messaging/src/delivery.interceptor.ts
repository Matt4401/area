import { parseMessage } from '@area/contracts';
import {
  type CallHandler,
  type ExecutionContext,
  Inject,
  Injectable,
  Logger,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RmqContext, RpcException } from '@nestjs/microservices';
import type { ConfirmChannel, ConsumeMessage, Options } from 'amqplib';
import { catchError, EMPTY, from, mergeMap, type Observable, tap, throwError } from 'rxjs';
import { MessagingClient } from './client.ts';
import { MessageFailure } from './failure.ts';
import { MESSAGING_OPTIONS, type MessagingOptions } from './options.ts';
import {
  ATTEMPT_HEADER,
  DEFAULT_RETRIES,
  deadLetterQueue,
  ERROR_CODE_HEADER,
  ERROR_MESSAGE_HEADER,
  PUBLISHER_HEADER,
  QUEUE_HEADER,
  retryQueue,
} from './queues.ts';

export const QUEUE_METADATA = 'area:messaging:queue';

/**
 * Runs around every handler declared with `@OnMessage` or `@OnRequest`
 * (ADR-0008):
 *
 * - validates the envelope against `contracts`; an invalid one goes to the
 *   dead-letter queue at once, since retrying cannot fix it;
 * - acks the message only once the handler has succeeded;
 * - on failure, republishes it to the next retry queue, or to the
 *   dead-letter queue with a short error code and message, then acks it.
 *
 * Requests (RPC) are never retried: a failure is answered as an error.
 */
@Injectable()
export class DeliveryInterceptor implements NestInterceptor {
  private readonly logger = new Logger('Messaging');
  private readonly retries: number;

  constructor(
    private readonly reflector: Reflector,
    private readonly client: MessagingClient,
    @Inject(MESSAGING_OPTIONS) options: MessagingOptions,
  ) {
    this.retries = options.retries ?? DEFAULT_RETRIES;
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const rpc = context.switchToRpc();
    const rmq = rpc.getContext<RmqContext>();
    const queue = this.reflector.get<string>(QUEUE_METADATA, context.getHandler());
    const delivery = {
      queue,
      message: rmq.getMessage() as ConsumeMessage,
      channel: rmq.getChannelRef() as ConfirmChannel,
      isRequest: Boolean((rmq.getMessage() as ConsumeMessage).properties.replyTo),
    };

    const parsed = parseMessage(rmq.getPattern(), rpc.getData());
    if (!parsed.ok) {
      const code = parsed.reason === 'invalid' ? 'invalid_message' : 'unknown_pattern';
      const failure = new MessageFailure(code, `${rmq.getPattern()} failed validation`, {
        retryable: false,
      });
      return from(this.fail(delivery, failure)).pipe(mergeMap(() => this.end(delivery, failure)));
    }

    return next.handle().pipe(
      tap({ complete: () => this.settle(() => delivery.channel.ack(delivery.message)) }),
      catchError((err: unknown) => {
        const failure = MessageFailure.from(err);
        if (failure.code === 'unexpected') this.logger.error(err);
        return from(this.fail(delivery, failure)).pipe(mergeMap(() => this.end(delivery, failure)));
      }),
    );
  }

  /** Events end quietly; a request's caller gets the error code. */
  private end(delivery: Delivery, failure: MessageFailure): Observable<never> {
    return delivery.isRequest
      ? throwError(() => new RpcException({ code: failure.code, message: failure.message }))
      : EMPTY;
  }

  /** Moves the message to its next queue, then acks it. */
  private async fail(delivery: Delivery, failure: MessageFailure): Promise<void> {
    const { queue, message, channel, isRequest } = delivery;
    const headers = { ...message.properties.headers };
    // Republished as this service: keep who sent it first (publisherOf).
    const publisher = this.client.publisherOf(message);
    if (publisher === undefined) delete headers[PUBLISHER_HEADER];
    else headers[PUBLISHER_HEADER] = publisher;
    const attempt = Number(headers[ATTEMPT_HEADER] ?? 0);
    const retry = failure.retryable && !isRequest && attempt < this.retries;

    const target = retry ? retryQueue(queue, attempt + 1) : deadLetterQueue(queue);
    if (retry) {
      headers[ATTEMPT_HEADER] = attempt + 1;
    } else {
      headers[ERROR_CODE_HEADER] = failure.code;
      headers[ERROR_MESSAGE_HEADER] = failure.message;
      headers[QUEUE_HEADER] = queue;
    }
    this.logger.warn(
      `${queue}: ${failure.code} (attempt ${attempt + 1}), message ${message.properties.messageId ?? '?'} to ${target}`,
    );

    try {
      await sendConfirmed(channel, target, message.content, {
        contentType: message.properties.contentType,
        messageId: message.properties.messageId,
        persistent: true,
        userId: this.client.user,
        headers,
      });
    } catch (err) {
      // Not moved: leave it to the broker, which delivers it again.
      this.logger.error(err);
      this.settle(() => channel.nack(message, false, true));
      return;
    }
    this.settle(() => channel.ack(message));
  }

  /**
   * Acks or nacks, ignoring a channel closed meanwhile: the broker then
   * delivers the message again, which is what an unacked message is for.
   */
  private settle(action: () => void): void {
    try {
      action();
    } catch (err) {
      this.logger.warn(`could not settle a message: ${(err as Error).message}`);
    }
  }
}

interface Delivery {
  readonly queue: string;
  readonly message: ConsumeMessage;
  readonly channel: ConfirmChannel;
  readonly isRequest: boolean;
}

const sendConfirmed = (
  channel: ConfirmChannel,
  queue: string,
  content: Buffer,
  options: Options.Publish,
) =>
  new Promise<void>((resolve, reject) => {
    channel.sendToQueue(queue, content, options, (err: unknown) =>
      err ? reject(err instanceof Error ? err : new Error(String(err))) : resolve(),
    );
  });
