import { Module } from '@nestjs/common';
import { DbModule } from '@area/db';
import { CatalogModule } from '#modules/catalog/catalog.module.ts';
import { CatalogReaderProvider, CatalogueProvider } from './catalogue.provider.ts';
import { WorkflowController } from './workflow.controller.ts';
import { WorkflowRepository } from './workflow.repository.ts';
import { WorkflowService } from './workflow.service.ts';

@Module({
  imports: [DbModule.forRoot({ name: 'workflow', envPrefix: 'WORKFLOW' }), CatalogModule],
  controllers: [WorkflowController],
  providers: [
    WorkflowRepository,
    WorkflowService,
    { provide: CatalogueProvider, useClass: CatalogReaderProvider },
  ],
})
export class WorkflowModule {}
