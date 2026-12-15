import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyAdapter } from '@nestjs/platform-fastify';
import type { FastifyInstance } from 'fastify';
import { ConfigService } from '@area/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { DbModule, type Db, getDbToken } from '@area/db';
import { type Auth, type AuthOptions, createAuth } from './auth.ts';
import { mountOAuthCallback } from './auth-callback.ts';
import { AuthController } from './auth.controller.ts';
import { GoogleIdTokenController } from './google-id-token.controller.ts';
import { GoogleStartController } from './google-start.controller.ts';
import { AUTH, VERIFICATION_MAILER } from './identity.tokens.ts';
import { USER_THROTTLER } from '#modules/gateway/http/throttling.ts';
import { LOGIN_THROTTLERS, LOGIN_THROTTLING } from './login-throttling.ts';
import { toMailLocale } from '#modules/identity/mail/confirmation-mail.ts';
import { ConfirmationMailer } from '#modules/identity/mail/confirmation-mailer.ts';
import { RegistrationController } from './registration.controller.ts';
import { SessionAuthenticator } from './session.authenticator.ts';
import { UnconfirmedAccountsPurge } from './unconfirmed-accounts.purge.ts';
import { Users } from './users.ts';

type VerificationMailer = AuthOptions['sendVerificationEmail'];

const optional = <K extends string>(key: K, value: string | undefined) =>
  value ? ({ [key]: value } as Record<K, string>) : {};

@Module({
  imports: [
    DbModule.forRoot({ name: 'identity', envPrefix: 'IDENTITY' }),
    // The one throttler setup of core (global): login budgets, plus the per-user one.
    ThrottlerModule.forRoot({
      ...LOGIN_THROTTLING,
      throttlers: [...LOGIN_THROTTLERS, USER_THROTTLER],
    }),
  ],
  controllers: [
    AuthController,
    GoogleIdTokenController,
    GoogleStartController,
    RegistrationController,
  ],
  // The auth-kit adapter: AppModule hands it to AuthKitModule. Nothing else leaves identity.
  exports: [SessionAuthenticator],
  providers: [
    Users,
    SessionAuthenticator,
    UnconfirmedAccountsPurge,
    {
      provide: ConfirmationMailer,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new ConfirmationMailer({
          host: config.getOrThrow<string>('SMTP_HOST'),
          port: config.getOrThrow<number>('SMTP_PORT'),
          secure: config.getOrThrow<boolean>('SMTP_SECURE'),
          ...optional('user', config.get<string>('SMTP_USER')),
          ...optional('password', config.get<string>('SMTP_PASSWORD')),
          from: config.getOrThrow<string>('MAIL_FROM'),
          webOrigin: config.getOrThrow<string>('WEB_ORIGIN'),
        }),
    },
    {
      provide: VERIFICATION_MAILER,
      inject: [ConfirmationMailer],
      useFactory:
        (mailer: ConfirmationMailer): VerificationMailer =>
        ({ email, token, locale }) =>
          mailer.send({ email, token, locale: toMailLocale(locale) }),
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
