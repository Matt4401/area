import { Module } from '@nestjs/common';
import { DbModule } from '@area/db';
import { CredentialsConsumer } from './credentials.consumer.ts';

@Module({
  imports: [DbModule.forRoot({ name: 'credentials', envPrefix: 'CREDENTIALS' })],
  controllers: [CredentialsConsumer],
})
export class CredentialsModule {}
