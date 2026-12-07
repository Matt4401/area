import { Module } from '@nestjs/common';
import { DbModule } from '@area/db';

@Module({ imports: [DbModule.forRoot({ name: 'credentials', envPrefix: 'CREDENTIALS' })] })
export class CredentialsModule {}
