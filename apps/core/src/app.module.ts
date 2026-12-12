import { Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { AuthKitModule } from '@area/auth-kit';
import { createConfigModule } from '@area/config';
import { MessagingModule } from '@area/messaging';
import { coreEnv } from './env.ts';
import { CatalogModule } from '#modules/catalog/catalog.module.ts';
import { CredentialsModule } from '#modules/credentials/credentials.module.ts';
import { EngineModule } from '#modules/engine/engine.module.ts';
import { GatewayModule } from '#modules/gateway/gateway.module.ts';
import { ProblemDetailsFilter } from '#modules/gateway/http/problem-details.filter.ts';
import { IdentityModule } from '#modules/identity/identity.module.ts';
import { SessionAuthenticator } from '#modules/identity/session.authenticator.ts';
import { SchedulerModule } from '#modules/scheduler/scheduler.module.ts';
import { WorkflowModule } from '#modules/workflow/workflow.module.ts';
import { ZodValidationPipe } from 'nestjs-zod';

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
        // In-process cron jobs (@Cron), e.g. identity's purge of unconfirmed accounts.
        ScheduleModule.forRoot(),
        ...CORE_MODULES,
        // Every route needs a session unless @Public() (ADR-0021). The adapter comes from
        // identity; once identity is its own service, the JWT adapter (#131) replaces it here.
        AuthKitModule.forRoot({ imports: [IdentityModule], authenticator: SessionAuthenticator }),
      ],
      providers: [
        // Every body, query and param typed with a Zod DTO is validated (ADR-0017), and every
        // error leaves as Problem Details (#117).
        { provide: APP_PIPE, useClass: ZodValidationPipe },
        { provide: APP_FILTER, useClass: ProblemDetailsFilter },
      ],
    };
  }
}
