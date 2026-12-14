import { Module } from '@nestjs/common';
import { DbModule } from '@area/db';
import { WorkflowRepository } from './workflow.repository.ts';

@Module({
  imports: [DbModule.forRoot({ name: 'workflow', envPrefix: 'WORKFLOW' })],
  providers: [WorkflowRepository],
})
export class WorkflowModule {}
