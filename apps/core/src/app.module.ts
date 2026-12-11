import { Module } from '@nestjs/common';
import { createConfigModule } from '@area/config';
import { MessagingModule } from '@area/messaging';
import { coreEnv } from './env.ts';
import { CatalogModule } from './modules/catalog/catalog.module.ts';
import { CredentialsModule } from './modules/credentials/credentials.module.ts';
import { EngineModule } from './modules/engine/engine.module.ts';
import { GatewayModule } from './modules/gateway/gateway.module.ts';
import { IdentityModule } from './modules/identity/identity.module.ts';
import { SchedulerModule } from './modules/scheduler/scheduler.module.ts';
import { WorkflowModule } from './modules/workflow/workflow.module.ts';

// ADR-0006: one module per bounded context, extractable into its own service.
export const CORE_MODULES = [
  GatewayModule,
  IdentityModule,
  CredentialsModule,
  WorkflowModule,
  CatalogModule,
  SchedulerModule,
  EngineModule,
];

@Module({})
export class AppModule {
  static async forRoot() {
    return {
      module: AppModule,
      imports: [
        await createConfigModule(coreEnv),
        MessagingModule.forRoot({ envPrefix: 'CORE' }),
        ...CORE_MODULES,
      ],
    };
  }
}
