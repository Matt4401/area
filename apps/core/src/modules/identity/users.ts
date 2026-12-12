import { Inject, Injectable } from '@nestjs/common';
import type { CurrentUserResponse } from '@area/contracts';
import { type Db, getDbToken } from '@area/db';
import { asc, eq } from 'drizzle-orm';
import { account, user } from './identity.schema.ts';

/** Reads users from identity's own database (never from another module, ADR-0006). */
@Injectable()
export class Users {
  constructor(@Inject(getDbToken('identity')) private readonly db: Db) {}

  /** The public view of a user: no password hash, no provider tokens. */
  async current(userId: string): Promise<CurrentUserResponse | null> {
    const [row] = await this.db
      .select({
        id: user.id,
        email: user.email,
        username: user.displayUsername,
        fallbackUsername: user.username,
      })
      .from(user)
      .where(eq(user.id, userId));
    if (!row) return null;
    const accounts = await this.db
      .select({ providerId: account.providerId })
      .from(account)
      .where(eq(account.userId, userId))
      .orderBy(asc(account.providerId));
    return {
      id: row.id,
      email: row.email,
      username: row.username ?? row.fallbackUsername,
      providers: accounts.map((a) => a.providerId),
    };
  }
}
