import { Module } from '@nestjs/common';
import { DbModule } from '@area/db';

@Module({ imports: [DbModule.forRoot({ name: 'identity', envPrefix: 'IDENTITY' })] })
export class IdentityModule {}
