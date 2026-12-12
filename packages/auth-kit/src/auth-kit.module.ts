import {
  type DynamicModule,
  type InjectionToken,
  Module,
  type ModuleMetadata,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AUTHENTICATOR } from './authenticator.ts';
import { AuthGuard } from './auth.guard.ts';

export interface AuthKitOptions {
  /** Modules that provide and export the adapter, e.g. `IdentityModule` in `core`. */
  readonly imports?: ModuleMetadata['imports'];
  /** Token of the {@link Authenticator} adapter, exported by one of `imports`. */
  readonly authenticator: InjectionToken;
}

@Module({})
export class AuthKitModule {
  /** Registers the global {@link AuthGuard}, backed by the given adapter. Import once, at the root. */
  static forRoot(options: AuthKitOptions): DynamicModule {
    return {
      module: AuthKitModule,
      imports: options.imports ?? [],
      providers: [
        { provide: AUTHENTICATOR, useExisting: options.authenticator },
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    };
  }
}
