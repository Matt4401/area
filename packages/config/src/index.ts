export { ConfigService } from '@nestjs/config';
export {
  createConfigModule,
  type ServiceConfigOptions,
  type TypedConfigService,
} from './config-module.ts';
export {
  type EnvProblem,
  type EnvSchema,
  EnvValidationError,
  validateEnv,
} from './validate-env.ts';
