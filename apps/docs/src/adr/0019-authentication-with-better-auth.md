---
status: proposed
date: 2026-12-11
decision-makers: AREA team
supersedes: —
superseded-by: —
amends: ADR-0007 (Google login on Android), ADR-0012 (session cookie SameSite)
---

# ADR-0019: Authentication with Better Auth

> **Decision:** the `identity` module implements accounts, sessions and Google login with **Better Auth** 1.7, used **as a library behind our own Nest controllers**. Sessions are **opaque and stored in the `identity` database**: a cookie on web, a signed Bearer token on Android. Every other module sees only a `Principal { userId }`, so `identity` can leave `core` without touching them.
> **Why:** every flow we need is built in and proven by a PoC against our PostgreSQL and migrations, so we write configuration and thin controllers instead of security code, while routes, contracts and errors stay ours.

## Context

Epic #27 requires that users register with a username, email and password, confirm the account by email, and log in locally or with Google (OpenID Connect) on web and Android ([requirements](../requirements.md#users-and-authentication), [MVP](../mvp.md#users-and-authentication)). Delegated access to services (GitHub OAuth2) is a different concern, owned by the `credentials` module (#28). OIDC answers *who the user is*, OAuth2 answers *what AREA may do on the user's behalf*.

Constraints already decided:

- `identity` is a module of `core` with its own database and role, and becomes its own service later ([ADR-0006](0006-mvp-service-split.md), [ADR-0001](0001-service-granularity.md)).
- Nest 12 on Fastify ([ADR-0002](0002-backend-framework.md)), Drizzle with committed SQL migrations ([ADR-0005](0005-orm.md)), payloads from `@area/contracts` documented in OpenAPI ([ADR-0017](0017-openapi-generation-from-zod-contracts.md)).
- Web client and API share one origin behind Traefik ([ADR-0012](0012-reverse-proxy.md)).
- No ADR covered authentication before this one (#118).

## Decision drivers

1. **Covers every flow of #27** (weight 3): registration with email confirmation, login by email or username, logout and revocation, Google on web, Google on Android, linking a Google identity to a local account.
2. **Little security-critical code of our own** (weight 3): password hashing, token generation, OAuth `state`, nonce and PKCE are where home-made code fails.
3. **Fits our stack and contracts** (weight 3): in-process on Fastify, tables in `identity`'s Drizzle migrations, our routes in OpenAPI with our error format.
4. **Ready for extraction** (weight 2): other services must be able to check a user without calling `identity` on every request.
5. **Operational footprint** (weight 2): containers and databases to run, secure and upgrade.
6. **Effort before login works on both clients** (weight 2): server work is due in milestone M02.2.
7. **Track record** (weight 2): maintenance and security process of the code we rely on.
8. **Reversibility** (weight 1): how hard it is to leave with our users' data.

## Options compared

|                     | **Better Auth (library + facade)** | Hand-rolled (`openid-client`) | Passport | Keycloak (external IdP) |
| :------------------ | :--------------------------------- | :---------------------------- | :------- | :---------------------- |
| What it is          | **TypeScript auth library: accounts, sessions, social login, plugins** | Our own sessions, verification tokens and linking; `openid-client` for Google | Strategy middleware (`passport-local`, `passport-google-oauth20`); sessions and accounts are ours | Separate identity server (JVM) with its own database and login pages |
| Where users live    | **Our `identity` tables (Drizzle)** | Our tables | Our tables | Keycloak's database |
| Android Google login | **ID token sign-in built in** | We verify the ID token | We verify the ID token | External-to-internal token exchange, a preview feature |

PoC (this PR, [`auth.integration.test.ts`](https://github.com/Matt4401/area/blob/main/apps/core/src/modules/identity/auth.integration.test.ts)): Better Auth 1.7.30 against PostgreSQL 18 (Testcontainers) with our committed migrations. Ten tests, one per claim below. Passport and Keycloak were not prototyped.

### Weighted decision matrix

Scores go from 1 (poor) to 5 (best). Weights come from the decision drivers: **3** = must-have, **2** = important, **1** = nice to have. **Total = Σ (weight × score)**. The last row recomputes with every weight at 1, to check the result does not depend on the weights we chose.

| Criterion | Weight | 1 means | 3 means | 5 means |
| :-- | :-: | :-- | :-- | :-- |
| 1. Covers every flow of #27 | 3 | A flow cannot be built as required | Every flow possible, but half or more written by us, or login screens outside our clients | Every flow built in, in our own screens |
| 2. Security-critical code we own | 3 | We write hashing, tokens and the OIDC checks | A library does the OIDC checks; we write hashing, tokens, sessions and verification | We write configuration and glue only |
| 3. Fits stack and contracts | 3 | Separate server, own database and login UI, routes outside our OpenAPI | In-process, but needs adapters to Fastify or its tables are outside our migrations | In-process on Fastify, our migrations, all routes in our OpenAPI with our errors |
| 4. Ready for extraction | 2 | Nothing other services can verify | Isolated module, token format and key publication written by us | Signed tokens with a published JWKS built in, or already a separate service |
| 5. Operational footprint | 2 | Extra server and database to run, patch and back up | One extra container | Library inside `core`, nothing new to run |
| 6. Effort before login works | 2 | We write five or six of the six flows | We write two or three flows, or configure and theme a new server product | Configuration and thin controllers only |
| 7. Track record | 2 | Security code with no outside review, or no release in two years | Maintained with a public advisory process, but under three years of 1.x or a high advisory rate | Maintained over five years, public advisory process, a foundation or company behind it |
| 8. Reversibility | 1 | Users in a store only that product reads | Users in our database, in the product's table shape | Our own schema |

| Criterion                          | Weight | **Better Auth** | Hand-rolled | Passport | Keycloak |
| :--------------------------------- | :----: | :-------------: | :---------: | :------: | :------: |
| 1. Covers every flow of #27        | 3      | **5**           | 3           | 3        | 3        |
| 2. Security-critical code we own   | 3      | **5**           | 3           | 3        | 5        |
| 3. Fits stack and contracts        | 3      | **4**           | 5           | 3        | 1        |
| 4. Ready for extraction            | 2      | **5**           | 3           | 3        | 5        |
| 5. Operational footprint           | 2      | **5**           | 5           | 5        | 1        |
| 6. Effort before login works       | 2      | **5**           | 1           | 2        | 3        |
| 7. Track record                    | 2      | **3**           | 1           | 1        | 5        |
| 8. Reversibility                   | 1      | **3**           | 5           | 5        | 2        |
| **Weighted total** (max 90)        |        | **81**          | 58          | 54       | 57       |
| Equal weights (max 40)             |        | **35**          | 26          | 25       | 25       |

Score notes:

- **Covers every flow**: Better Auth has email verification, the `username` plugin, Google ID token sign-in and account linking built in (PoC tests). Keycloak's login pages are its own themes, outside our Vue and Compose screens, and a native local login on Android would need the password grant, which [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700) says must not be used; Android Google login needs its external-to-internal token exchange, documented as a preview feature (not tested here).
- **Stack fit**: Better Auth gets 4, not 5, because the Google callback is a browser redirect served by its own handler, outside our OpenAPI. Passport is built around Express; on Fastify it needs `@fastify/passport` and a session plugin (not tested here). Keycloak runs outside our stack with its own database.
- **Extraction**: the Better Auth `jwt` plugin issues a JWT from a session and publishes the JWKS; the PoC verifies one with `jose`. Hand-rolled and Passport would need us to build both.
- **Footprint**: Keycloak adds a JVM server and a database to run, patch and back up.
- **Effort**: hand-rolled means writing all six flows; Passport's strategies cover local login and the Google redirect, leaving four.
- **Track record**: Keycloak is a CNCF project maintained since 2014. Better Auth reached 1.0 in November 2024 and has published 49 advisories since (4 critical, 24 high), several on flows we use (OAuth state, linking, verified email); all are fixed in 1.7.16 or earlier, and we pin 1.7.30. `passport` was last released in November 2023 and `passport-google-oauth20` in March 2019 (npm registry). Hand-rolled session code would be reviewed by nobody but us.
- **Reversibility**: Better Auth's rows live in our database, in its table shape, with standard scrypt hashes (`salt:key` hex, PoC test), so leaving is a data migration. Leaving Keycloak means exporting a realm.

**Limit of this result**: Better Auth leads hand-rolled by 23 points (81 to 58), resting on effort, flow coverage and security code. No change of one or two weights between 1 and 3 makes another option win (recomputed by script), and equal weights agree (35 to 26). The weak spot is the track record: a new critical advisory on a flow we use is the plausible risk, so `## Confirmation` asks for a dependency watch.

## Decision

### Better Auth as a library

- `identity` creates the Better Auth instance ([`auth.ts`](https://github.com/Matt4401/area/blob/main/apps/core/src/modules/identity/auth.ts)) and keeps it private. Nest controllers under `/api/auth/*` take `@area/contracts` DTOs, call `auth.api.*` and return our error format.
- Only `GET /api/auth/callback/:provider` reaches Better Auth's own HTTP handler, mounted as a raw Fastify route ([`auth-callback.ts`](https://github.com/Matt4401/area/blob/main/apps/core/src/modules/identity/auth-callback.ts)). Every other Better Auth route stays unreachable (PoC: `POST /api/auth/sign-up/email` gets 404).
- Only `identity` imports `better-auth`, enforced by an ESLint rule in `@area/eslint-config`.
- Plugins: `username`, `bearer` and `jwt`. Telemetry is off.

### Accounts

- Login with **email or username** and a password, hashed with Better Auth's default **scrypt**.
- **Email confirmation is required** before the first login. The link is valid **24 hours**; a resend endpoint answers the same way whether or not the account exists.
- Unconfirmed accounts are **deleted after 24 hours**, so nobody can hold an address they do not own (#125).
- Ids are UUIDs generated by PostgreSQL. Other modules store a plain `user_id`, with no foreign key across databases.

### Sessions

- **Opaque sessions in the `identity` database**, 7 days, renewed on use (Better Auth defaults). Logout deletes the row, so revocation is immediate.
- **Web**: an `HttpOnly` cookie, `Secure` over HTTPS, **`SameSite=Lax`**. This amends [ADR-0012](0012-reverse-proxy.md), which allowed `Strict`: the Google callback (and GitHub's in #28) is a cross-site top-level navigation that must carry the cookie.
- **Android**: the same session as a Bearer token (`bearer` plugin), kept in the Keystore-backed storage of [ADR-0007](0007-android-client.md).
- The database stores the raw session token; clients hold `token.signature`, an HMAC with `BETTER_AUTH_SECRET`. With `requireSignature: true`, a token read from a leaked database is refused (PoC test).

### Google

- **Web**: `core` is the OAuth confidential client. Better Auth handles `state`, nonce and PKCE server-side; the redirect URI is `<public URL>/api/auth/callback/google`.
- **Android**: Credential Manager ("Sign in with Google") returns a Google ID token. The app sends it to `core`, which checks its signature, issuer and audience (the **web** client ID) through `signInSocial` with `idToken`. This replaces AppAuth with a custom redirect scheme for Google login in [ADR-0007](0007-android-client.md); AppAuth stays available for other OAuth flows on Android.
- Google access and refresh tokens are never used (identity only), but Better Auth stores them, so they are **encrypted at rest** (`encryptOAuthTokens`).

### Account linking

A Google identity is linked to a local account with the same email **only if** Google reports `email_verified` **and** the local account is confirmed. No provider is trusted to skip either check. Otherwise sign-in fails with `OAUTH_LINK_ERROR`, and the 24-hour purge frees the address. A new email creates a new account, confirmed by Google (PoC tests).

### Designed for extraction

```mermaid
flowchart LR
  C[Web / Android] -- cookie or Bearer --> T[Traefik]
  T -- ForwardAuth --> I[identity]
  I -- short-lived JWT --> T
  T -- JWT --> S[workflow, credentials, ...]
  S -. JWKS, cached .-> I
```

- A new package `packages/auth-kit` holds the `Principal { userId }`, an `Authenticator` port, a global guard, `@CurrentUser()` and `@Public()`. At the MVP, `identity` provides an in-process adapter (#123, #124).
- `identity` owns every route under `/api/auth/*`, so extracting it is a Traefik router change, invisible to clients and cookies.
- **Target after extraction: phantom token.** Clients keep opaque sessions. Traefik ForwardAuth asks `identity` to exchange the session for a JWT valid 15 minutes (`jwt` plugin, EdDSA by default). Each service checks it against `identity`'s JWKS, so there is no call to `identity` per request and no header that services trust blindly. The PoC issues such a JWT and verifies it with `jose`; the JWT adapter of `auth-kit` and the ForwardAuth route are #131.
- Rejected: ForwardAuth with a trusted `X-User-Id` header (any internal caller can forge it), and every service calling `identity` per request (a hard runtime dependency on `identity`).
- `credentials` (#28) uses the same `Principal` for its user-facing routes. The connector → `credentials` token RPC is service-to-service and decided in #28. Unattended workflow runs never call `identity`.
- `identity` will publish versioned user events (e.g. `user.deleted`) through the outbox when account deletion arrives.

## Security

| Aspect           | Content |
| ---------------- | ------- |
| Attack surface   | Public `/api/auth/*` routes (our controllers) and the OAuth callback (Better Auth's handler). Better Auth's other routes, including `/token` and `/jwks`, are not mounted. |
| What we get      | Scrypt hashing; signed session cookies and Bearer tokens, refused if read raw from the database; `state`, nonce and PKCE on the Google redirect; ID token signature, issuer and audience checks; confirmation tokens that expire; linking refused into an unconfirmed account; Google tokens and JWT private keys encrypted with the secret. |
| What we must do  | Keep `BETTER_AUTH_SECRET` (at least 32 characters) in the environment only, distinct per host. **Rate-limit and check `Origin` in our controllers or Traefik**: Better Auth's rate limiter and CSRF origin check live in its HTTP router, which our facade bypasses. Never enable the session cookie cache or secondary storage (GHSA-fvxx-76fc-893x). Pin the exact version and upgrade within a week of any advisory on a plugin we use. Purge unconfirmed accounts (#125). |
| Residual risks   | Better Auth's advisory rate; a leaked `BETTER_AUTH_SECRET` lets anyone sign session tokens and decrypt stored Google tokens; the session token sits raw in the database, so database plus secret is a full compromise; the package installs adapters we do not use (Kysely, Prisma, MongoDB). |
| Related features | SEC-AUTH, SEC-CRYPTO, SEC-DEPS, SEC-THREAT |

## Consequences

- `identity` gains its tables (`user`, `session`, `account`, `verification`, `jwks`) and a migration generated from [`identity.schema.ts`](https://github.com/Matt4401/area/blob/main/apps/core/src/modules/identity/identity.schema.ts). Their shape follows Better Auth; a Better Auth upgrade can bring a migration.
- `core` requires `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` and `WEB_ORIGIN`, plus both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` or neither (`.env.example`). Rotating the secret signs everyone out.
- Each auth route costs a controller, a contract and an OpenAPI entry. That is the price of keeping our contracts and error format.
- The web client uses cookies and never sees the token; the Android client stores a Bearer token and uses Credential Manager for Google.
- Better Auth upgrades are reviewed like a security change: changelog, advisories, PoC suite.

## Confirmation

- The PoC suite passes in CI on every change to `identity` (`auth.integration.test.ts`): scrypt hash and UUID id, login refused before confirmation, email or username login, tampered confirmation refused, signed Bearer accepted and raw database token refused, logout revokes, JWT verified against the JWKS, Google ID token links or creates, wrong audience refused, linking into an unconfirmed account refused, only the callback route mounted.
- A dependency advisory check covering `better-auth` runs in CI (SEC-DEPS). If Better Auth publishes a critical advisory on a flow we use and has no fix within two weeks, this ADR is reopened.
- Rate limits and the `Origin` check on `/api/auth/*` have their own tests before the web login ships (#124, #125).
