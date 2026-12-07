import { Module } from '@nestjs/common';
import { DbModule } from '@area/db';

@Module({ imports: [DbModule.forRoot({ name: 'workflow', envPrefix: 'WORKFLOW' })] })
export class WorkflowModule {}
