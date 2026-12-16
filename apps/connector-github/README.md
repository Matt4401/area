# connector-github

An AREA connector service (ADR-0006). Shared logic (Nest bootstrap, config,
database, broker, outbox relay, `GET /health`, manifest validation and
publication, migrations) comes from
[`@area/connector-kit`](../../packages/connector-kit): this folder only holds
what is specific to this connector. See [Connectors](../../CONTRIBUTING.md#connectors).

## GitHub App

The full setup guide, with troubleshooting, is on the docs site: [GitHub connector](../docs/src/connectors/github.md).

Users connect GitHub through a **GitHub App** ([ADR-0023](../../apps/docs/src/adr/0023-delegated-credentials.md)),
not an OAuth App: its permissions are set on the app, so the manifest declares no scopes.

| Setting                         | Value                                                          |
| ------------------------------- | -------------------------------------------------------------- |
| Callback URL                    | `<PUBLIC_URL>/api/connections/github/callback`                 |
| Expire user authorization tokens | on (8 hour access token, rotated refresh token)               |
| Repository permissions          | Metadata: read. Issues: read and write (issues, labels, assignees, comments). Pull requests: read and write (new pull requests, review requests). Actions: read (failed runs). Contents: read (releases). |
| Installation                    | Install the app on the repositories workflows will use: a user token only sees what the app is installed on. After adding a permission, accept it on each installation (GitHub asks). |

Put the install page in `OAUTH_GITHUB_INSTALL_URL` (`https://github.com/apps/<app slug>/installations/new`),
and the client id and secret in `OAUTH_GITHUB_CLIENT_ID` and `OAUTH_GITHUB_CLIENT_SECRET`
of the root `.env` (read by `core`, not by this connector). Never commit them.

## What it offers

| Node                         | Kind     | Parameters                                                     | Publishes                                                                 |
| ---------------------------- | -------- | -------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `github.issue_opened`        | Action   | `repository`                                                   | `title`, `body`, `url`, `number`, `author`, `labels`, `createdAt`         |
| `github.pull_request_opened` | Action   | `repository`                                                   | `title`, `body`, `url`, `number`, `author`, `branch`, `baseBranch`, `draft`, `createdAt` |
| `github.workflow_run_failed` | Action   | `repository`, `branch` (optional)                              | `workflow`, `branch`, `commit`, `author`, `url`, `runNumber`, `failedAt`  |
| `github.release_published`   | Action   | `repository`                                                   | `tag`, `name`, `notes`, `url`, `prerelease`, `author`, `publishedAt`      |
| `github.add_label`           | REAction | `repository`, `issueNumber`, `label`                           | `labels`                                                                  |
| `github.assign`              | REAction | `repository`, `issueNumber`, `assignee`                        | `assignees`                                                               |
| `github.comment`             | REAction | `repository`, `issueNumber`, `body`                            | `commentId`, `commentUrl`                                                 |
| `github.create_issue`        | REAction | `repository`, `title`, `body` (optional), `labels` (optional)  | `number`, `url`                                                           |
| `github.close_issue`         | REAction | `repository`, `issueNumber`, `reason` (optional), `comment` (optional) | `state`, `url`                                                    |
| `github.request_review`      | REAction | `repository`, `pullNumber`, `reviewer`                         | `reviewers`, `url`                                                        |

`repository` is `owner/name`, picked from the repositories the GitHub App is installed on. `issueNumber` and `pullNumber` are text so a workflow can fill them from an earlier step, e.g. `{{ trigger.number }}` to act on the issue that started it; the job checks they are positive whole numbers.

- **Polling.** The kit sends a tick every 60 s (`pollIntervalSeconds`) and runs the Action's poll function (ADR-0025): it locks the trigger, drops the keys it already sent and sends each new event to the engine once. **Only what happens after the workflow was enabled fires**, so enabling it on a repository with 200 issues starts no run. At most 50 events leave per poll, the rest on the next polls. The newest page is read with the stored ETag (a `304` costs no rate limit).
  - Issues and pull requests (`issue:<id>`, `pull_request:<id>`): the cursor is the highest number seen (they share one numbering), so one edited later is not reported again. At most 300 are read per poll.
  - Failed runs (`run:<id>:<attempt>`) and releases (`release:<id>`): the cursor is the time the run failed or the release was published, since their ids do not follow that order. A re-run that fails again is a new event; a draft release fires when it is published.
- **Errors.** A `429`, a `403` with an exhausted rate limit, a `5xx`, a timeout and a network error are retryable (`rate_limited`, `github_unavailable`); a rate limit also pauses the ticks for as long as GitHub asks. A `401` is `token_revoked`: the poll reports the token as rejected and the user reconnects. The other `4xx` (`github_rejected`) will not change, so they fail at once. Messages are fixed text: no token, address or response body.
- **Redelivery.** A job runs once per `runId + attempt + nodeId + try` (`handleReactionJob`); a redelivery republishes its stored result.

## Known limits

- **A crash during a job leaves its effect unknown.** The kit runs a job at most once: one found still running after a restart is reported `interrupted` and not run again, because GitHub does not deduplicate comments or new issues and a second run could post a second one. The comment or issue may or may not exist; the node fails and the user decides. `add_label`, `assign`, `close_issue` and `request_review` are idempotent on GitHub's side but follow the same rule.
- **`labels` is a comma separated text.** The manifest has no array type (ADR-0020), so a condition `labels contains bug` also matches `debug`.
- **Everything is found by polling**, so an event is seen within one polling interval, not at once. An issue or a pull request deleted before the next tick is never seen. Only the 100 most recent failed runs and releases are read per poll.
- **A body or a comment is cut or refused, never changed silently:** an issue body is cut at 10 000 characters in the event; a comment over 65 536 characters fails with `content_too_long`.

## Try it without core

The scheduler and the engine are not needed: the scripts publish the message `core` would send, then print what the connector put in its outbox for the engine.

```sh
# Stack with the host ports open (loopback only), see the root README.
docker compose -f compose.yaml -f compose.dev.yaml up -d postgres rabbitmq core connector-github

# The user id is the AREA user who connected GitHub on the web client.
pnpm --filter @area/connector-github dev:tick -- --user <user id> --param repository=owner/name
pnpm --filter @area/connector-github dev:job -- --user <user id> --reaction github.add_label \
  --param repository=owner/name --param issueNumber=1 --param label=bug
```

- `dev:tick` polls `github.issue_opened` unless `--action` names another one (e.g. `--action github.workflow_run_failed`), and fires what happened in the last 24 hours (`--since <time>` changes that). It prints the trigger id and `enabledAt`: pass both again (`--trigger <id> --since <time>`) to poll from the cursor; a later `--since` starts the cursor over.
- `dev:job` prints the `job.result` (or fails after 15 s if the connector is not answering).
- They read `RABBITMQ_ADMIN_PASSWORD`, `POSTGRES_PASSWORD`, `RABBITMQ_PORT` and `POSTGRES_PORT` from the root `.env`. `DEV_BROKER_URL` and `DEV_DATABASE_URL` override the URLs.
- Without `core` running, a job fails with `token_unavailable` (retryable): the connector asked `credentials` for a token and nobody answered. That is the expected result and proves the path.

## Layout

| Path                      | What goes there                                                     |
| ------------------------- | ------------------------------------------------------------------- |
| `src/manifest.ts`         | Name, Actions and REActions. Validated at boot.                     |
| `src/env.ts`              | This connector's variables, on top of the base and database ones.   |
| `src/db/db.ts`            | Its database: connection name and variable prefix.                  |
| `src/db/schema.ts`        | Its Drizzle tables, private to it (ADR-0004).                       |
| `src/db/migrations/`      | Generated by `pnpm db:generate`, committed as written.              |
| `src/connector.ts`        | What is handed to `connector-kit`; add Nest modules to `imports`.   |
| `src/jobs.consumer.ts`    | Handlers of its queue: `handlePollTick` (ADR-0025) and `handleReactionJob` (ADR-0024) call the poll function and the REActions below. |
| `src/actions/`            | `github.issue_opened`: its poll function.                           |
| `src/reactions/`          | `github.add_label`, `github.assign`, `github.comment`.              |
| `src/github/`             | GitHub REST client, error mapping, parameter checks, token access.  |
| `src/options.ts`          | The repository picker (`@OptionsFor`).                              |
| `scripts/`                | `dev:tick` and `dev:job`: play `core`'s part on the broker.         |
| `src/main.ts`             | App entrypoint (`node dist/main.js`).                               |
| `src/migrate.ts`          | Migrate entrypoint (`node dist/migrate.js`), owner role.            |
| `Dockerfile`              | One image for the app and its migrate job.                          |
| `compose.yaml`            | Its db-bootstrap, broker-bootstrap, migrate and app services.       |

## Environment

| Key                                            | Required | Default      | Read by  |
| ---------------------------------------------- | -------- | ------------ | -------- |
| `CONNECTOR_GITHUB_DATABASE_URL`              | yes      |              | app: runtime role URL |
| `CONNECTOR_GITHUB_DB_*`                      | no       | see [`@area/db`](../../packages/db/README.md#environment) | app: pool and timeouts |
| `CONNECTOR_GITHUB_BROKER_URL`                | yes      |              | app: `amqp://connector-github:<password>@rabbitmq:5672/area` |
| `CONNECTOR_GITHUB_MIGRATION_DATABASE_URL`    | yes      |              | migrate: owner role URL |
| `PORT`                                         | no       | `3000`       | app      |
| `NODE_ENV`                                     | no       | `production` | app      |
| `LOG_LEVEL`                                    | no       | `log`        | app      |
| `HEARTBEAT_INTERVAL_MS`                        | no       | `30000`      | app: how often it tells core it is alive (keep core's `CATALOG_UNAVAILABLE_AFTER_MS` at 3x) |

In Compose, the URLs are built from `CONNECTOR_GITHUB_DB_OWNER_PASSWORD`,
`CONNECTOR_GITHUB_DB_RUNTIME_PASSWORD` and `CONNECTOR_GITHUB_BROKER_PASSWORD`
in the root `.env` (see `compose.yaml`). `GET /health` answers `503 degraded`
while the broker is not reachable.

## Scripts

```sh
pnpm --filter @area/connector-github build     # compile to dist/
pnpm --filter @area/connector-github test      # includes the GET /health test
pnpm --filter @area/connector-github start     # needs CONNECTOR_GITHUB_DATABASE_URL and _BROKER_URL
pnpm --filter @area/connector-github migrate   # needs CONNECTOR_GITHUB_MIGRATION_DATABASE_URL
```
