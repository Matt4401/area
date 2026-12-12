import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { type Db, getDbToken } from '@area/db';
import { and, eq, lt } from 'drizzle-orm';
import { EMAIL_VERIFICATION_TTL_S } from './auth.ts';
import { user } from './identity.schema.ts';

export const PURGE_JOB = 'purge-unconfirmed-accounts';

/**
 * Deletes accounts still unconfirmed when their confirmation link has expired (24 h, #125), so
 * nobody keeps an email or a username they do not own: Google never links into an unconfirmed
 * account (ADR-0021), and the name becomes free to register again. Sessions and accounts cascade;
 * confirmation tokens are signed JWTs, not rows, and die with their 24 h expiry.
 *
 * Runs hourly in every core instance: the DELETE is idempotent, so concurrent runs are harmless.
 */
@Injectable()
export class UnconfirmedAccountsPurge {
  private readonly logger = new Logger(UnconfirmedAccountsPurge.name);

  constructor(@Inject(getDbToken('identity')) private readonly db: Db) {}

  @Cron(CronExpression.EVERY_HOUR, { name: PURGE_JOB })
  async run(): Promise<void> {
    try {
      const deleted = await this.purge();
      if (deleted > 0) this.logger.log(`Purged ${deleted} unconfirmed account(s)`);
    } catch (error) {
      // The next run retries; a failing purge must not crash the process.
      this.logger.error('Purge of unconfirmed accounts failed', error);
    }
  }

  /** Deletes the accounts created before `now - 24 h` and still unconfirmed; returns how many. */
  async purge(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - EMAIL_VERIFICATION_TTL_S * 1000);
    const deleted = await this.db
      .delete(user)
      .where(and(eq(user.emailVerified, false), lt(user.createdAt, cutoff)))
      .returning({ id: user.id });
    return deleted.length;
  }
}
