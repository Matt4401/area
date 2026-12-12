# @area/auth-kit

How a `core` module or any service knows **who is calling**, without knowing how `identity` authenticates. Every HTTP route is protected by a global guard; a route reads the caller as a `Principal { userId }`. How the session is checked is an adapter, chosen once by the app ([ADR-0019](../../apps/docs/src/adr/0019-authentication-with-better-auth.md)).

```ts
import { CurrentUser, type Principal, Public } from '@area/auth-kit';

@Controller('workflows')
export class WorkflowsController {
  @Get()
  list(@CurrentUser() user: Principal) {
    return this.workflows.listFor(user.userId);
  }

  @Public()
  @Get('templates')
  templates() {
    return this.workflows.templates();
  }
}
```

## Use it in a module

- **Protected by default.** Any HTTP route of the app needs a valid session. No session, or one the adapter rejects: `401`.
- **`@Public()`** on a handler or a controller opens it to anonymous requests. The adapter is not called.
- **`@CurrentUser()`** gives the `Principal`. It holds a `userId` (UUID) and nothing else: store that `user_id` in your own tables, never a copy of the email or username, and never a foreign key to `identity`'s database (ADR-0006).
- Using `@CurrentUser()` on a `@Public()` route is a bug: it fails with a 500 instead of returning an anonymous user.

A module never imports `identity` or Better Auth to know the user: only this package.

## Plug an adapter

The app imports `AuthKitModule.forRoot` **once**, in its root module, with the module that provides the adapter:

```ts
@Module({
  imports: [
    IdentityModule,
    AuthKitModule.forRoot({ imports: [IdentityModule], authenticator: SessionAuthenticator }),
  ],
})
export class AppModule {}
```

`authenticator` is the injection token of a provider exported by one of `imports`. `forRoot` registers it under `AUTHENTICATOR` and adds `AuthGuard` as a global guard (`APP_GUARD`).

| App                         | Adapter                                                              | Issue |
| --------------------------- | -------------------------------------------------------------------- | ----- |
| `core` (MVP)                | In-process, from `identity`: cookie or Bearer → Better Auth session | #124  |
| A service after extraction  | JWT from Traefik ForwardAuth, checked against `identity`'s JWKS      | #131  |

## Write an adapter

Implement `Authenticator`: take the request headers (lower-cased names, as Node gives them), return the `Principal`, or `null` for anything missing, invalid, expired or revoked. Never throw for bad credentials: the guard turns `null` into the 401.

```ts
@Injectable()
export class SessionAuthenticator implements Authenticator {
  async authenticate(headers: RequestHeaders): Promise<Principal | null> {
    const session = await this.sessions.find(headers.cookie, headers.authorization);
    return session ? { userId: session.userId } : null;
  }
}
```

The adapter gets headers only, never the Fastify request, so it works the same behind any HTTP framework and in tests.

## Rules

- **No dependency on Better Auth or `core`.** Enforced by this package's ESLint config and checked by `src/boundaries.test.ts`. Extracting `identity` must not drag them into every service.
- **The 401 is a bare `UnauthorizedException`.** The app's exception filter gives it the common error format (#117), so the kit does not depend on it.
- **Only HTTP routes are guarded.** Broker consumers and other non-HTTP handlers pass through: they carry service-to-service trust, not a user session (decided in #28).
- **Testing a module:** import `AuthKitModule.forRoot` with a stub adapter, as `src/auth-kit.test.ts` does.
