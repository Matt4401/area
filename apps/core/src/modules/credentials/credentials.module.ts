import { Module } from '@nestjs/common';
import { ConfigService } from '@area/config';
import { DbModule } from '@area/db';
import { CatalogModule } from '#modules/catalog/catalog.module.ts';
import { ConnectionsController } from './connections.controller.ts';
import { ConnectionsRepository } from './connections.repository.ts';
import { Connections } from './connections.service.ts';
import { CredentialsConsumer } from './credentials.consumer.ts';
import { KeyRotation } from './key-rotation.ts';
import {
  clientFromEnv,
  installUrlFromEnv,
  OAUTH_SETTINGS,
  OAuthProviders,
  type OAuthSettings,
} from './oauth-providers.ts';
import { PendingAuthorizations } from './pending-authorizations.repository.ts';
import { type Keyring, TokenCipher } from './token-cipher.ts';
import { TokenIssuer } from './token-issuer.ts';

@Module({
  imports: [DbModule.forRoot({ name: 'credentials', envPrefix: 'CREDENTIALS' }), CatalogModule],
  controllers: [CredentialsConsumer, ConnectionsController],
  providers: [
    {
      provide: TokenCipher,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new TokenCipher(config.getOrThrow<Keyring>('CREDENTIALS_ENCRYPTION_KEYS')),
    },
    {
      provide: OAUTH_SETTINGS,
      inject: [ConfigService],
      useFactory: (config: ConfigService): OAuthSettings => ({
        allowedHosts: config.getOrThrow<string[]>('OAUTH_ALLOWED_HOSTS'),
        clientFor: (service) => clientFromEnv(service),
        installUrlFor: (service) => installUrlFromEnv(service),
      }),
    },
    ConnectionsRepository,
    PendingAuthorizations,
    OAuthProviders,
    Connections,
    TokenIssuer,
    KeyRotation,
  ],
})
export class CredentialsModule {}
