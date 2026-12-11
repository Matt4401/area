import { type DynamicModule, Module } from '@nestjs/common';
import { getDbToken, type Db } from '@area/db';
import { MessagingClient } from './client.ts';
import { OutboxRelay, type OutboxRelayOptions } from './outbox.ts';

/** Injection token of the relay of database `name`. */
export const getOutboxRelayToken = (name: string) => `OutboxRelay:${name}`;

/**
 * Runs the outbox relay of one database registered with `DbModule.forRoot({ name })`.
 * Needs `MessagingModule.forRoot`. Register it once per database that has an outbox.
 */
@Module({})
export class OutboxModule {
  static forRoot(options: { readonly db: string } & OutboxRelayOptions): DynamicModule {
    const { db, ...relay } = options;
    const token = getOutboxRelayToken(db);
    return {
      module: OutboxModule,
      providers: [
        {
          provide: token,
          inject: [getDbToken(db), MessagingClient],
          useFactory: (database: Db, messaging: MessagingClient) =>
            new OutboxRelay(database, messaging, relay),
        },
      ],
      exports: [token],
    };
  }
}
