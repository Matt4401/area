import { Injectable } from '@nestjs/common';
import { ReactionError, TokenClient } from '@area/connector-kit';
import { MessageFailure } from '@area/messaging';
import { GmailApi } from './api.ts';

/** The Gmail API client, wired from `GMAIL_API_URL` (default: gmail.googleapis.com). */
export const gmailApiProvider = {
  provide: GmailApi,
  useFactory: () => new GmailApi(process.env.GMAIL_API_URL || undefined),
};

/**
 * Runs a call with the user's access token, asked from `credentials` at that moment and dropped
 * after it (ADR-0023). A token failure becomes a `ReactionError`, which keeps its code and whether
 * `core` may retry it (a failed refresh is transient, a revoked grant is not).
 */
@Injectable()
export class GmailService {
  constructor(
    private readonly tokens: TokenClient,
    readonly api: GmailApi,
  ) {}

  async withToken<T>(
    userId: string,
    call: (token: string, api: GmailApi) => Promise<T>,
  ): Promise<T> {
    let token: string;
    try {
      token = await this.tokens.forUser(userId);
    } catch (err) {
      if (err instanceof MessageFailure) {
        throw new ReactionError(err.code, err.message, err.retryable);
      }
      throw err;
    }
    return call(token, this.api);
  }
}
