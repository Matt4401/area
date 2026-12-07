import type { DynamicModule } from '@nestjs/common';
import { ConfigModule, type ConfigModuleOptions, type ConfigService } from '@nestjs/config';
import type { z } from 'zod';
import { type EnvSchema, validateEnv } from './validate-env.ts';

/** `ConfigModule.forRoot` options, minus the ones this helper owns. */
export type ServiceConfigOptions = Omit<
  ConfigModuleOptions,
  'validate' | 'validationSchema' | 'validationOptions' | 'load'
>;

/**
 * `ConfigService` typed by a service's schema. With `{ infer: true }`, an
 * unknown key or a wrong value type fails `typecheck`:
 *
 * ```ts
 * constructor(private readonly config: TypedConfigService<typeof coreEnv>) {}
 * const port = this.config.get('PORT', { infer: true }); // number
 * ```
 */
export type TypedConfigService<S extends EnvSchema> = ConfigService<z.output<S>, true>;

/**
 * `ConfigModule.forRoot` that validates `process.env` (and the env file, if
 * any) against `schema` at startup. Global and cached by default.
 *
 * If validation fails, the returned promise rejects with an
 * `EnvValidationError`, so the app does not finish bootstrapping.
 */
export function createConfigModule<S extends EnvSchema>(
  schema: S,
  options: ServiceConfigOptions = {},
): Promise<DynamicModule> {
  return ConfigModule.forRoot({
    isGlobal: true,
    cache: true,
    ...options,
    validate: (env) => validateEnv(schema, env),
  });
}
