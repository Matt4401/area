import { Module } from '@nestjs/common';
import { DbModule } from '@area/db';
import { CatalogModule } from '#modules/catalog/catalog.module.ts';
import { CatalogReaderProvider, CatalogueProvider } from './catalogue.provider.ts';
import { WorkflowController } from './workflow.controller.ts';
import { WorkflowReader } from './workflow.reader.ts';
import { WorkflowRepository } from './workflow.repository.ts';
import { WorkflowService } from './workflow.service.ts';

@Module({
  imports: [DbModule.forRoot({ name: 'workflow', envPrefix: 'WORKFLOW' }), CatalogModule],
  controllers: [WorkflowController],
  providers: [
    WorkflowRepository,
    WorkflowReader,
    WorkflowService,
    { provide: CatalogueProvider, useClass: CatalogReaderProvider },
  ],
  // The engine reads workflows through WorkflowReader only (ADR-0006).
  exports: [WorkflowReader],
})
export class WorkflowModule {}
