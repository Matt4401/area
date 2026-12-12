import type { MessagePattern as Pattern } from '@area/contracts';
import { applyDecorators, SetMetadata, UseInterceptors } from '@nestjs/common';
import { EventPattern, MessagePattern } from '@nestjs/microservices';
import { DeliveryInterceptor, QUEUE_METADATA } from './delivery.interceptor.ts';
import { queueTransport } from './queues.ts';

/**
 * Handles one message pattern consumed from `queue`. The handler receives the
 * validated envelope (`@Payload() message: Message<'reaction.job.v1'>`); the
 * message is acked once it returns, retried or dead-lettered if it throws
 * (see `MessageFailure`).
 */
export const OnMessage = (queue: string, pattern: Pattern) =>
  applyDecorators(
    EventPattern(pattern, queueTransport(queue)) as MethodDecorator,
    SetMetadata(QUEUE_METADATA, queue),
    UseInterceptors(DeliveryInterceptor),
  );

/** Answers one request pattern (RPC) consumed from `queue`; the return value is the reply. */
export const OnRequest = (queue: string, pattern: Pattern) =>
  applyDecorators(
    MessagePattern(pattern, queueTransport(queue)) as MethodDecorator,
    SetMetadata(QUEUE_METADATA, queue),
    UseInterceptors(DeliveryInterceptor),
  );
