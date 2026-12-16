# connector-gmail

The Gmail connector: a workflow starts when an email arrives, and sends or answers email on the user's behalf (epic #271). An AREA connector service (ADR-0006): shared logic (Nest bootstrap, config, database, broker, outbox relay, `GET /health`, manifest validation and publication, migrations, poll and job handling) comes from [`@area/connector-kit`](../../packages/connector-kit), and this folder only holds what is specific to Gmail. See [Connectors](../../CONTRIBUTING.md#connectors).

It talks to `core` through RabbitMQ only: poll ticks and reaction jobs come in on its queue, events and job results leave through its outbox, and the user's token is asked from `credentials` over the broker.

## What it offers

| Id                     | Kind                      | Parameters                                                                | Publishes                                                                                                                                    |
| ---------------------- | ------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `gmail.email_received` | Action, polled every 60 s | `label`: picked from the user's labels, `INBOX` when empty                | `subject`, `from`, `to`, `snippet`, `bodyText` (plain text part, first 8 KB), `messageId`, `threadId`, `url`, `receivedAt`, `hasAttachments` |
| `gmail.send_email`     | REAction                  | `to` (1 to 10 addresses, comma separated), `subject`, `body` (plain text) | `messageId`, `threadId`                                                                                                                      |
| `gmail.reply_to_email` | REAction                  | `messageId` (usually the trigger's), `body`                               | `messageId`, `threadId`                                                                                                                      |

- **Email received** reads the mailbox history (`users.history.list`, `messageAdded`, filtered on the label) from a cursor that holds the last history id, then each new message. One event per email, keyed `message:<id>`: a replayed tick publishes nothing again. The first poll of a trigger only records where the mailbox is, so enabling a workflow on a full inbox starts no run.
- **Reply** answers the sender (its `Reply-To`, else its `From`) in the original thread, with `In-Reply-To` and `References`, under `Re: <subject>`.
- An email is untrusted data. Only its `text/plain` part is read, never its HTML; nothing of it (address, subject, body) is logged. Values that reach an outgoing header are checked: a line break in `to` or `subject` is refused (`invalid_header`), so trigger data cannot add a hidden `Bcc`, and an address must be a plain `local@domain` (`invalid_recipient`).

### Errors

Gmail's answers become a code and whether `core` may retry ([`src/gmail/api.ts`](src/gmail/api.ts)). Messages are fixed texts: no token, address or response body.

| Gmail answer                                                   | Code                                                                           | Retryable                                                      |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| 429, or 403 with `rateLimitExceeded` / `userRateLimitExceeded` | `rate_limited`                                                                 | yes; a poll also pauses its trigger (`Retry-After`, else 60 s) |
| 5xx, network error, timeout                                    | `gmail_unavailable`                                                            | yes                                                            |
| 401                                                            | `token_revoked`                                                                | no; a poll reports the token as rejected                       |
| 403 with `insufficientPermissions` / `accessNotConfigured`     | `gmail_forbidden`                                                              | no                                                             |
| 404                                                            | `not_found`                                                                    | no                                                             |
| other 4xx                                                      | `gmail_rejected`                                                               | no                                                             |
| bad parameter (before any call)                                | `invalid_parameter`, `content_too_long`, `invalid_header`, `invalid_recipient` | no                                                             |

## Connecting Google

Users connect their Google account through `core` (OAuth2 with PKCE, [ADR-0023](../../apps/docs/src/adr/0023-delegated-credentials.md)). This connector never sees the client secret nor stores a token: it asks `credentials` for one each time it acts. One OAuth client, set up once per deployment:

1. In the [Google Cloud console](https://console.cloud.google.com/), create or pick a project and enable the **Gmail API**.
2. **OAuth consent screen**: user type _External_, publishing status **Testing**, and add every team member as a **test user**. The Gmail scopes are _restricted_: Google has not verified them for this app, so only test users can consent (out of scope for the MVP, epic #271).
3. Add the scopes `gmail.readonly` and `gmail.send`.
4. **Credentials → Create credentials → OAuth client ID**, type _Web application_, authorized redirect URI `<PUBLIC_URL>/api/connections/gmail/callback` (e.g. `http://localhost/api/connections/gmail/callback`).
5. Put the client in the root `.env`, read by `core`, then recreate `core`:

   ```sh
   OAUTH_GMAIL_CLIENT_ID=<id>.apps.googleusercontent.com
   OAUTH_GMAIL_CLIENT_SECRET=<secret>
   OAUTH_ALLOWED_HOSTS=github.com,accounts.google.com,oauth2.googleapis.com
   ```

The manifest asks for `access_type=offline` and `prompt=consent`, so Google returns a refresh token on every connection and `credentials` renews the one-hour access token on demand. While the app stays in testing mode, Google expires the refresh token after 7 days: the connection then shows as revoked and the user reconnects.

## Try it without core

The scheduler and the engine are not needed: the scripts publish the message `core` would send, then print what the connector put in its outbox for the engine.

```sh
# Stack with the host ports open (loopback only), see the root README.
docker compose -f compose.yaml -f compose.dev.yaml up -d postgres rabbitmq core connector-gmail

# The user id is the AREA user who connected Gmail on the web client (Services page).
pnpm --filter @area/connector-gmail dev:tick -- --user <user id>
#   -> prints the trigger id and enabledAt, and no event: the first poll records the cursor.
#   Send an email to that mailbox, then poll from the cursor:
pnpm --filter @area/connector-gmail dev:tick -- --user <user id> --trigger <id> --since <enabledAt>
#   -> prints one event.detected with the email's keys.

pnpm --filter @area/connector-gmail dev:job -- --user <user id> --reaction gmail.send_email \
  --param to=you@example.com --param subject=Hello --param body='Sent from AREA'
pnpm --filter @area/connector-gmail dev:job -- --user <user id> --reaction gmail.reply_to_email \
  --param messageId=<messageId from the event> --param body='Thanks, we are on it'
```

- `dev:tick` watches `INBOX`; `--param label=<label id>` watches another label (ids as `Label_12`, from the label picker or `users.labels.list`). Changing the label, or a later `--since`, starts the cursor over.
- `dev:job` prints the `job.result` (or fails after 15 s if the connector is not answering).
- They read `RABBITMQ_ADMIN_PASSWORD`, `POSTGRES_PASSWORD`, `RABBITMQ_PORT` and `POSTGRES_PORT` from the root `.env`. `DEV_BROKER_URL` and `DEV_DATABASE_URL` override the URLs.
- Without `core` running, a job fails with `token_unavailable` (retryable): the connector asked `credentials` for a token and nobody answered. That is the expected result and proves the path.

## Environment

| Key                                      | Required | Default                                                   | Read by                                                                                     |
| ---------------------------------------- | -------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `CONNECTOR_GMAIL_DATABASE_URL`           | yes      |                                                           | app: runtime role URL                                                                       |
| `CONNECTOR_GMAIL_DB_*`                   | no       | see [`@area/db`](../../packages/db/README.md#environment) | app: pool and timeouts                                                                      |
| `CONNECTOR_GMAIL_BROKER_URL`             | yes      |                                                           | app: `amqp://connector-gmail:<password>@rabbitmq:5672/area`                                 |
| `CONNECTOR_GMAIL_MIGRATION_DATABASE_URL` | yes      |                                                           | migrate: owner role URL                                                                     |
| `PORT`                                   | no       | `3000`                                                    | app                                                                                         |
| `NODE_ENV`                               | no       | `production`                                              | app                                                                                         |
| `LOG_LEVEL`                              | no       | `log`                                                     | app                                                                                         |
| `GMAIL_API_URL`                          | no       | `https://gmail.googleapis.com`                            | app: only tests and local fakes change it                                                   |
| `HEARTBEAT_INTERVAL_MS`                  | no       | `30000`                                                   | app: how often it tells core it is alive (keep core's `CATALOG_UNAVAILABLE_AFTER_MS` at 3x) |

In Compose, the URLs are built from `CONNECTOR_GMAIL_DB_OWNER_PASSWORD`,
`CONNECTOR_GMAIL_DB_RUNTIME_PASSWORD` and `CONNECTOR_GMAIL_BROKER_PASSWORD`
in the root `.env` (see `compose.yaml`). `GET /health` answers `503 degraded`
while the broker is not reachable.

## Scripts

```sh
pnpm --filter @area/connector-gmail build     # compile to dist/
pnpm --filter @area/connector-gmail test      # unit tests, and the integration ones on a PostgreSQL container
pnpm --filter @area/connector-gmail dev:tick  # see Try it without core
pnpm --filter @area/connector-gmail dev:job
pnpm --filter @area/connector-gmail start     # needs CONNECTOR_GMAIL_DATABASE_URL and _BROKER_URL
pnpm --filter @area/connector-gmail migrate   # needs CONNECTOR_GMAIL_MIGRATION_DATABASE_URL
```

## Layout

| Path                                         | What goes there                                                       |
| -------------------------------------------- | --------------------------------------------------------------------- |
| `src/manifest.ts`                            | Name, Actions and REActions. Validated at boot.                       |
| `src/gmail/api.ts`                           | The Gmail REST client and its error mapping.                          |
| `src/gmail/gmail.service.ts`                 | Runs a call with the user's token, asked from `credentials`.          |
| `src/gmail/message.ts`                       | Reading a received email: headers, plain text part, the event's keys. |
| `src/gmail/mime.ts`                          | Building an outgoing email; header and address checks.                |
| `src/actions/`                               | `gmail.email_received`: the poll function `handlePollTick` calls.     |
| `src/reactions/`                             | `gmail.send_email` and `gmail.reply_to_email`.                        |
| `src/options.ts`                             | The label picker (`@OptionsFor`).                                     |
| `src/nodes.module.ts` | Providers of its nodes. The kit consumes the queue and calls the `@ActionHandler` and `@ReactionHandler` functions. |
| `src/env.ts`                                 | This connector's variables, on top of the base and database ones.     |
| `src/db/`                                    | Its database: outbox, job results, trigger cursors (ADR-0004).        |
| `src/test-support.ts`, `src/fake-mailbox.ts` | A fake Gmail API for the tests.                                       |
| `scripts/`                                   | `dev:tick` and `dev:job`.                                             |
| `src/main.ts`, `src/migrate.ts`              | App and migrate entrypoints.                                          |
| `Dockerfile`, `compose.yaml`                 | One image for the app and its migrate job; its Compose services.      |

## Known limits

- **An email can be sent twice.** `handleReactionJob` claims a job before running it, so a redelivered job never calls Gmail again. But `users.messages.send` takes no idempotency key: if the connector crashes after Gmail accepted the email and before the job's result is committed, the job is reported `interrupted` (not retryable), and a retry the user starts sends the email a second time. The window is the length of one database commit.
- **Emails can be missed after a long pause.** Gmail keeps the mailbox history for about a week. A trigger whose cursor is older (the connector or the workflow was off that long) gets a `404`: the cursor restarts from now, the gap is logged, and the emails received in between never start a run.
- **Only the team can connect.** The Gmail scopes are restricted and Google has not verified this app, which stays in testing mode: only the test users of the Google Cloud project can consent, and their refresh token expires after 7 days (the connection then shows as revoked and the user reconnects). Verification is out of scope for the MVP.
- No attachments, no HTML body, no push notifications (Pub/Sub): out of scope for epic #271.
