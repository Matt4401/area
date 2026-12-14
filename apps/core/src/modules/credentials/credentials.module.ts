import { Module } from '@nestjs/common';
import { ConfigService } from '@area/config';
import { DbModule } from '@area/db';
import { ConnectionsRepository } from './connections.repository.ts';
import { CredentialsConsumer } from './credentials.consumer.ts';
import { type Keyring, TokenCipher } from './token-cipher.ts';

@Module({
  imports: [DbModule.forRoot({ name: 'credentials', envPrefix: 'CREDENTIALS' })],
  controllers: [CredentialsConsumer],
  providers: [
    {
      provide: TokenCipher,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new TokenCipher(config.getOrThrow<Keyring>('CREDENTIALS_ENCRYPTION_KEYS')),
    },
    ConnectionsRepository,
  ],
})
export class CredentialsModule {}
