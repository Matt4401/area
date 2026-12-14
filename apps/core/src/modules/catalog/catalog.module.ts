import { Module } from '@nestjs/common';
import { DbModule } from '@area/db';
import { CatalogConsumer } from './catalog.consumer.ts';
import { CatalogController } from './catalog.controller.ts';
import { CatalogReader } from './catalog.reader.ts';
import { ParamOptionsController } from './param-options.controller.ts';
import { CatalogRepository } from './catalog.repository.ts';

@Module({
  imports: [DbModule.forRoot({ name: 'catalog', envPrefix: 'CATALOG' })],
  controllers: [CatalogConsumer, CatalogController, ParamOptionsController],
  providers: [CatalogRepository, CatalogReader],
  // Other modules read the catalogue through CatalogReader only (ADR-0020).
  exports: [CatalogReader],
})
export class CatalogModule {}
