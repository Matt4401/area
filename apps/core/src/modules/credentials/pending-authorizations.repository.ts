import { Injectable } from '@nestjs/common';
import { type Db, InjectDb } from '@area/db';
import { and, eq, gt, lt } from 'drizzle-orm';
import { pendingAuthorizations } from './credentials.schema.ts';

/** How long the user has to grant access on the provider's page. */
export const PENDING_AUTHORIZATION_TTL_MS = 10 * 60_000;

@Injectable()
export class PendingAuthorizations {
  constructor(@InjectDb('credentials') private readonly db: Db) {}

  /** Records a new authorization, and drops the expired ones of everyone. */
  async start(state: string, userId: string, service: string, codeVerifier: string): Promise<void> {
    const now = new Date();
    await this.db.delete(pendingAuthorizations).where(lt(pendingAuthorizations.expiresAt, now));
    await this.db.insert(pendingAuthorizations).values({
      state,
      userId,
      service,
      codeVerifier,
      expiresAt: new Date(now.getTime() + PENDING_AUTHORIZATION_TTL_MS),
    });
  }

  /**
   * Deletes and returns the PKCE verifier of the authorization `state` names, if this user
   * started it for this service and it has not expired. A second call gets nothing.
   */
  async consume(state: string, userId: string, service: string): Promise<string | undefined> {
    const [row] = await this.db
      .delete(pendingAuthorizations)
      .where(
        and(
          eq(pendingAuthorizations.state, state),
          eq(pendingAuthorizations.userId, userId),
          eq(pendingAuthorizations.service, service),
          gt(pendingAuthorizations.expiresAt, new Date()),
        ),
      )
      .returning({ codeVerifier: pendingAuthorizations.codeVerifier });
    return row?.codeVerifier;
  }
}
