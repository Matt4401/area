import { Inject, Logger, Module, type OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyAdapter } from '@nestjs/platform-fastify';
import type { FastifyInstance } from 'fastify';
import { ConfigService } from '@area/config';
import { DbModule, type Db, getDbToken } from '@area/db';
import { type Auth, type AuthOptions, createAuth } from './auth.ts';
import { mountOAuthCallback } from './auth-callback.ts';

/** Injection token of the Better Auth instance. Never exported outside identity. */
export const AUTH = Symbol('AUTH');
/** Injection token of the confirmation mail sender (real SMTP sender: #119). */
export const VERIFICATION_MAILER = Symbol('VERIFICATION_MAILER');

type VerificationMailer = AuthOptions['sendVerificationEmail'];

const logger = new Logger('IdentityModule');

@Module({
  imports: [DbModule.forRoot({ name: 'identity', envPrefix: 'IDENTITY' })],
  providers: [
    {
      provide: VERIFICATION_MAILER,
      // Placeholder until the SMTP mailer lands (#119): logs the send, never the token.
      useValue: (async () => {
        logger.warn('No mailer configured: confirmation mail not sent');
      }) satisfies VerificationMailer,
    },
    {
      provide: AUTH,
      inject: [getDbToken('identity'), ConfigService, VERIFICATION_MAILER],
      useFactory: (db: Db, config: ConfigService, sendVerificationEmail: VerificationMailer) => {
        const clientId = config.get<string>('GOOGLE_CLIENT_ID');
        const clientSecret = config.get<string>('GOOGLE_CLIENT_SECRET');
        return createAuth({
          db,
          secret: config.getOrThrow<string>('BETTER_AUTH_SECRET'),
          baseUrl: config.getOrThrow<string>('BETTER_AUTH_URL'),
          webOrigin: config.getOrThrow<string>('WEB_ORIGIN'),
          ...(clientId && clientSecret ? { google: { clientId, clientSecret } } : {}),
          sendVerificationEmail,
        });
      },
    },
  ],
})
export class IdentityModule implements OnModuleInit {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    private readonly adapterHost: HttpAdapterHost,
  ) {}

  onModuleInit(): void {
    const adapter = this.adapterHost.httpAdapter as unknown as FastifyAdapter;
    mountOAuthCallback(adapter.getInstance<FastifyInstance>(), this.auth);
  }
}
