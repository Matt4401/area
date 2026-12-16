---
status: proposed
date: 2026-12-14
decision-makers: AREA team
supersedes: —
superseded-by: —
amends: ADR-0020 (OAuth2 endpoints in the manifest)
---

# ADR-0023: Delegated credentials

> **Decision:** the `credentials` module runs the OAuth 2.0 authorization code flow with PKCE itself, on **oauth4webapi**, from endpoints each connector declares in its manifest. Tokens live only in the `credentials` database, encrypted with **AES-256-GCM** under a versioned key from the environment, and are refreshed on demand under a row lock. GitHub is a **GitHub App**.
> **Why:** delegated tokens stay in the one module that owns them, we control refresh and its errors, a new service needs no change in `core`, and the protocol code comes from an OpenID-certified, dependency-free library.

## Context

Hooks and reactions run with no user present, so AREA keeps each user's delegated access to services and uses it unattended ([requirements](../requirements.md#users-and-authentication), epic #28). OAuth 2.0 answers *what AREA may do for the user*; it is kept apart from OIDC login, which answers *who the user is* ([ADR-0021](0021-authentication-with-better-auth.md)).

Constraints already decided:

- `credentials` is a module of `core` with its own database and role ([ADR-0006](0006-mvp-service-split.md)). Connectors get a short-lived access token through the token RPC, over direct reply-to; **no token is ever in a persisted message, an outbox row or the dead-letter queue** ([ADR-0008](0008-message-broker.md)).
- Connectors register at startup and appear in `about.json` without touching `core` (ENG-EXT, [ADR-0020](0020-service-catalogue-and-about-json.md)). A manifest declares `auth: { type: 'oauth2', scopes }` today.
- GitHub is the only OAuth2 service at the MVP; Discord uses a bot ([MVP](../mvp.md#users-and-authentication)). Since 2026-12-16, Discord users connect their account too ([ADR-0006](0006-mvp-service-split.md#mvp-connectors)).
- SEC-CRYPTO asks for an authenticated cipher, a key outside the source, the repository and the database, no token in logs, documented key rotation and detected tampering.

## Decision drivers

1. **Tokens stay in `credentials`** (weight 3): obtained, stored and refreshed by the module that owns them.
2. **Control of refresh** (weight 3): GitHub rotates the refresh token on every use, so two concurrent refreshes break the grant. A revoked grant (the user must reconnect) and a network error (try again) need different answers.
3. **Little protocol code of our own** (weight 3): PKCE, `state` and token response checks are where home-made code fails.
4. **A new service without touching `core`** (weight 2): ENG-EXT.
5. **Track record** (weight 2): maintenance and review of the protocol code.
6. **Footprint** (weight 1): dependencies and moving parts.

## Options compared

|                    | **Own flow on oauth4webapi** | Own flow on arctic | Better Auth account linking | OAuth in each connector |
| :----------------- | :--------------------------- | :----------------- | :-------------------------- | :---------------------- |
| What it is         | **Generic OAuth 2.0 / OIDC client primitives (panva); we write the routes** | Generic `OAuth2Client` plus one class per provider (pilcrow); we write the routes | `linkSocial` / `genericOAuth` and `getAccessToken` in `identity` | Each connector holds its client secret and runs the exchange |
| Where tokens live  | **`credentials` database** | `credentials` database | `identity`'s `account` table | Sent to `credentials` over the broker, or kept by the connector |

### Weighted decision matrix

Scores go from 1 (poor) to 5 (best). Weights come from the decision drivers: **3** = must-have, **2** = important, **1** = nice to have. **Total = Σ (weight × score)**. The last row recomputes with every weight at 1, to check the result does not depend on the weights we chose.

| Criterion | Weight | 1 means | 3 means | 5 means |
| :-- | :-: | :-- | :-- | :-- |
| 1. Tokens stay in `credentials` | 3 | Stored in another module's database | Stored by `credentials`, but obtained elsewhere and carried in a message | Obtained and stored by `credentials` only |
| 2. Control of refresh | 3 | The library refreshes without a lock and reports every failure the same way | We hold the lock, but the provider's error code is lost or the refresh is spread over several services | We call refresh under our lock and read the provider's error code |
| 3. Protocol code we own | 3 | We write PKCE, `state` and the token response checks | A library does PKCE and the token request; we write `state` storage and the callback | All built in |
| 4. New service without `core` | 2 | Code in `core` per service | Configuration in `core`'s code per service | A connector and environment variables only |
| 5. Track record | 2 | Unreviewed code, or no release in two years | Maintained, no outside conformance testing, or a high advisory rate | Maintained and certified against an OAuth conformance suite |
| 6. Footprint | 1 | A new service or message flow | A new dependency with its own dependencies | No dependency, or one already installed |

| Criterion                         | Weight | **oauth4webapi** | arctic | Better Auth | Each connector |
| :-------------------------------- | :----: | :--------------: | :----: | :---------: | :------------: |
| 1. Tokens stay in `credentials`   | 3      | **5**            | 5      | 1           | 3              |
| 2. Control of refresh             | 3      | **5**            | 5      | 1           | 3              |
| 3. Protocol code we own           | 3      | **3**            | 3      | 5           | 2              |
| 4. New service without `core`     | 2      | **5**            | 5      | 3           | 5              |
| 5. Track record                   | 2      | **5**            | 3      | 3           | 3              |
| 6. Footprint                      | 1      | **5**            | 4      | 5           | 3              |
| **Weighted total** (max 70)       |        | **64**           | 59     | 38          | 43             |
| Equal weights (max 30)            |        | **28**           | 25     | 18          | 19             |

Score notes:

- **Tokens stay in `credentials`**: Better Auth stores linked accounts in `identity`'s `account` table, mixing delegated access into login and making GitHub a linked sign-in account. Connectors running the exchange would hand tokens to `credentials` in a message.
- **Control of refresh**: Better Auth 1.7.30's `getValidAccessToken` refreshes and updates the row with no lock, and turns any failure into `FAILED_TO_GET_ACCESS_TOKEN` (read in `dist/api/routes/account.mjs`). Both libraries let us call the refresh grant ourselves and expose the provider's `error` (oauth4webapi's `ResponseBodyError`, arctic's `OAuth2RequestError`).
- **Protocol code we own**: Better Auth also stores `state` and the PKCE verifier; with a library we keep them ourselves (see [Authorization](#authorization)). Per-connector OAuth repeats this code in every connector.
- **New service without `core`**: oauth4webapi and arctic's `OAuth2Client` both take the endpoints as data, so the manifest can carry them. Better Auth's `genericOAuth` is configured in `identity`'s code.
- **Track record**: oauth4webapi is certified against the OpenID Foundation's Basic, FAPI 1.0 and FAPI 2.0 relying party profiles and has no dependencies (its README); arctic has no conformance certification. Better Auth published 49 advisories since 1.0 ([ADR-0021](0021-authentication-with-better-auth.md#weighted-decision-matrix)).
- **Footprint**: arctic depends on three `@oslojs` packages (npm registry, 3.7.0).

**Limit of this result**: oauth4webapi leads arctic by 5 points (64 to 59), resting on track record and footprint only: both fit our design equally. No single weight change makes arctic win; even dropping track record entirely leaves oauth4webapi ahead, 54 to 53 (recomputed by script). Equal weights agree, 28 to 25. Both libraries are interchangeable behind our own routes, so a problem with oauth4webapi and GitHub is a small swap, checked in `## Confirmation`.

### Other choices

| Choice | Chosen | Rejected, and why |
| :-- | :-- | :-- |
| GitHub registration | **GitHub App**: fine-grained permissions on the app, user tokens valid 8 hours, refresh token valid 6 months and rotated on use | OAuth App: broad scopes, tokens that never expire unless opted in, so nothing to refresh. GitHub calls GitHub Apps "preferred over OAuth apps", and from 5 January 2027 new apps only get expiring tokens ([GitHub docs](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens)). |
| Cipher | **AES-256-GCM** from `node:crypto` | XChaCha20-Poly1305 (`@noble/ciphers`): a larger nonce, but a direct dependency for a volume of writes where GCM's random 96-bit nonce is safe. Better Auth's `symmetricEncrypt`: a key derived by SHA-256 from a passphrase, no associated data, and only `identity` may import `better-auth`. AES-GCM is the industry default: Cloud KMS's `GOOGLE_SYMMETRIC_ENCRYPTION` is AES-256-GCM, and Google's Tink recommends AES-GCM. |
| Per-service configuration | **Endpoints in the manifest, client id and secret in `core`'s environment** | Endpoints in `core`'s code: every OAuth2 service would touch `core`, against ENG-EXT. Secrets in connectors: see the matrix. |

## Decision

### Configuration

- The manifest's `oauth2` variant gains `authorizationUrl`, `tokenUrl` and an optional `revocationUrl` (RFC 7009). This amends [ADR-0020](0020-service-catalogue-and-about-json.md); no connector declares `oauth2` yet, so nothing migrates. GitHub ignores `scopes`: a GitHub App's permissions are set on its registration.
- `core` reads `OAUTH_<SERVICE>_CLIENT_ID` and `OAUTH_<SERVICE>_CLIENT_SECRET` (`<SERVICE>` in upper snake case). A service with `oauth2` and no client in the environment shows as not connectable.
- `core` only calls `https` endpoints whose host is in `OAUTH_ALLOWED_HOSTS`, so a rogue manifest cannot receive a code or the client secret.
- The `oauth2` variant may also declare `authorizationParams`, extra parameters of the authorization URL from a closed list: `access_type` and `prompt` (#272), and `permissions`, what Discord grants the bot it adds to a server during the connection ([ADR-0006](0006-mvp-service-split.md#mvp-connectors)). Google only returns a refresh token with `access_type=offline`, and only on the first consent unless `prompt=consent` asks again, so without them a Gmail connection would die after one hour. The list is closed so a manifest cannot set `state`, `redirect_uri`, `client_id` or the PKCE parameters; `core` also sets its own parameters last. A new name is a contract change.

> **Amended (2026-12-15, #341):** GitHub now adds an `iss` parameter to its authorization response (RFC 9207) and names itself `https://github.com/login/oauth`, the folder of its authorize URL. `core` takes the origin as the issuer of a provider without metadata, so it refused every GitHub callback. `withKnownIssuer` maps those two names onto the configured issuer before the response is validated; any other `iss` is still refused, which keeps the mix-up defence the parameter exists for. The GitHub App's registration and permissions are described in [GitHub connector](../connectors/github.md).

> **Amended (2026-12-16): install page.** A GitHub App's user token only reaches repositories the app is installed on, so connecting an account alone gives an empty list. `core` reads an optional `OAUTH_<SERVICE>_INSTALL_URL`, `https` and on a host of `OAUTH_ALLOWED_HOSTS`: the callback sends the user there after a first connection, and `GET /api/connections` returns it as `installUrl` so the clients can link to it. It is in the environment, not in the manifest, because it names the deployment's own app. Rejected: GitHub's "request user authorization during installation", one step instead of two, but its install link carries no PKCE challenge, and a user whose app is already installed is not sent back.

### Authorization

- `GET /api/connections/{service}/authorize` creates a **pending authorization** row in `credentials`: a random `state`, the PKCE verifier (`S256`), the user id, 10 minutes of validity. It redirects to the provider.
- `GET /api/connections/{service}/callback` needs the user's session (the cookie is `SameSite=Lax`, [ADR-0021](0021-authentication-with-better-auth.md#sessions)), deletes the pending row matching `state` and that user, and refuses the callback if there is none: a replayed, expired, foreign or unsolicited callback stores nothing (SEC-AUTH). It then exchanges the code with the verifier and stores the tokens.
- The redirect URI is `<public URL>/api/connections/{service}/callback`, registered exactly with the provider.

### Storage

- One `connection` row per user and service: encrypted access and refresh tokens, their expiries, granted scopes, status (`connected`, `revoked`) and the key version.
- **AES-256-GCM**, a random 12-byte nonce per encryption, stored as `nonce ‖ ciphertext ‖ tag`. The associated data is `<user id>:<service>:<access|refresh>`, so a ciphertext copied to another row or field fails to decrypt.
- Keys come from `CREDENTIALS_ENCRYPTION_KEYS` only, as `<version>:<base64 of 32 bytes>` entries separated by commas; the highest version encrypts. `core` refuses to start without a valid key. Keys are never in the repository or PostgreSQL.
- **Rotation**: add a new version and restart. At startup, `core` re-encrypts every row still on an older key, in batches with `SKIP LOCKED` so several instances share the work, and logs how many rows are left; every write also uses the current key. The old version is removed once no row uses it.
- Only the repository decrypts. No token is logged; the tests capture the logs and look for them.

### Token request and refresh

- `credentials` answers `token.request.v1` only when the request comes from `connector-<service>`, as RabbitMQ verified it (`user_id`), the rule the catalog applies to manifests. Requests sent through `MessagingClient.request` will set `user_id` (#189).
- A token with less than 5 minutes left is refreshed first, inside a transaction holding the row lock (`SELECT … FOR UPDATE`): a second request waits and reads the new token.
- `invalid_grant` or GitHub's `bad_refresh_token` marks the connection `revoked` and answers `revoked`; the user sees it and reconnects. A network error or a 5xx answers `refresh_failed`, which the connector retries. A connection unused for 6 months ends `revoked` this way.

### Disconnect

`DELETE /api/connections/{service}` calls the manifest's `revocationUrl` when there is one, then always deletes the row; a failed revocation is logged without the token. GitHub's revocation endpoint (`DELETE /applications/{client_id}/grant`) is not RFC 7009, so for GitHub the grant stays on GitHub's side until the user removes it from their GitHub settings or it expires; AREA no longer holds any token for it.

## Security

| Aspect           | Content |
| ---------------- | ------- |
| Attack surface   | Two user routes per OAuth2 service (authorize, callback), the connections API, the token RPC queue, and outbound calls to the declared endpoints. |
| What we get      | PKCE `S256`, single-use `state` bound to the user, token response checks by oauth4webapi; authenticated encryption that detects tampering and row swapping; refresh tokens rotated by GitHub; tokens only over direct reply-to, only to the connector of that service. |
| What we must do  | Keep `CREDENTIALS_ENCRYPTION_KEYS` and the client secrets in the environment only, distinct per host. Keep `OAUTH_ALLOWED_HOSTS` to the providers we use. Hold the row lock on every refresh. Never log a token, a code or a verifier. Make `MessagingClient.request` set `user_id` (#189). |
| Residual risks   | Database plus encryption key is a full compromise of the stored tokens. A token handed to a connector is usable until it expires (8 hours for GitHub). GitHub grants are not revoked at the provider on disconnect. Several `core` instances share one key and one database, so rotation is per deployment, not per instance. |
| Related features | SEC-CRYPTO, SEC-AUTH, SEC-THREAT, SYS-SECRETS |

## Consequences

- `credentials` gains its tables (`connection`, `pending_authorization`) and `core` requires `CREDENTIALS_ENCRYPTION_KEYS` and `OAUTH_ALLOWED_HOSTS` (`.env.example`), plus one client id and secret per OAuth2 service.
- The manifest contract changes (`@area/contracts`) before the GitHub connector declares `oauth2`.
- `@area/messaging` RPC requests carry the verified broker user.
- Work is split in #187 (storage), #188 (authorization and disconnect), #189 (token RPC and refresh), #190 (web screen) and #191 (lifecycle page).

## Confirmation

- #187's tests: a stored token reads back unchanged, the raw row holds no part of it, an altered ciphertext or a ciphertext moved to another row fails to decrypt, `core` refuses to start without a key.
- #188's tests against a fake provider: a missing, reused, expired or foreign `state` stores nothing; the exchange works with oauth4webapi against GitHub on the compose stack. If oauth4webapi cannot talk to GitHub's token endpoint without workarounds, arctic's `OAuth2Client` replaces it and this ADR is amended.
- #189's tests: two concurrent requests for an expired token make one refresh; `bad_refresh_token` gives `revoked`; a request from another connector's broker user gets no token; no token in the logs, the outbox or the dead-letter queue.
