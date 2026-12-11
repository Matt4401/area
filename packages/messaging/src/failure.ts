const CODE = /^[a-z][a-z0-9_]*$/;
const MAX_MESSAGE = 200;

/**
 * Thrown by a message handler to say why it failed. A retryable failure goes
 * to the next retry queue; a permanent one, or the last attempt, goes to the
 * dead-letter queue. Any other error counts as retryable, code `unexpected`.
 *
 * ```ts
 * throw new MessageFailure('rate_limited', 'GitHub answered 429', { retryable: true });
 * ```
 */
export class MessageFailure extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, options: { retryable: boolean; cause?: unknown }) {
    super(message.slice(0, MAX_MESSAGE), { cause: options.cause });
    if (!CODE.test(code)) throw new Error(`Invalid failure code "${code}": use snake_case`);
    this.name = 'MessageFailure';
    this.code = code;
    this.retryable = options.retryable;
  }

  /** The failure of anything a handler threw. */
  static from(err: unknown): MessageFailure {
    return err instanceof MessageFailure
      ? err
      : new MessageFailure('unexpected', 'Unexpected error', { retryable: true, cause: err });
  }
}
