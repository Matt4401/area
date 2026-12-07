import { Module } from '@nestjs/common';
import { DbModule } from '@area/db';

@Module({ imports: [DbModule.forRoot({ name: 'engine', envPrefix: 'ENGINE' })] })
export class EngineModule {}
