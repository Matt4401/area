# connector-discord

The Discord service of AREA (epic #37, [ADR-0006](../../apps/docs/src/adr/0006-mvp-service-split.md)).
One **AREA bot** reads and posts for every user: nobody connects a Discord account, so the
manifest declares `auth: none` and the bot token is this connector's own configuration.
Shared logic (Nest bootstrap, config, database, broker, outbox relay, `GET /health`, manifest
publication, migrations, poll ticks and reaction jobs) comes from
[`@area/connector-kit`](../../packages/connector-kit). See [Connectors](../../CONTRIBUTING.md#connectors).

## Nodes

| Id | Kind | Parameters | Outputs |
| --- | --- | --- | --- |
| `discord.message_posted` | Action | `channel` (picker), `prefix` (optional, e.g. `!bug`) | `content`, `author`, `authorId`, `messageId`, `url`, `postedAt` |
| `discord.send_message` | REAction | `channel` (picker), `content` | `messageId`, `channelId`, `url` |
| `discord.send_dm` | REAction | `user` (a Discord user id, or `{{ trigger.authorId }}`), `content` | `messageId`, `channelId` |

- **message_posted** is polled every 30 s through the kit's `handlePollTick`
  ([ADR-0025](../../apps/docs/src/adr/0025-hooks-polling-and-event-identification.md)). It
  reads `GET /channels/{id}/messages?after=<last id>`, oldest first. Its cursor
  (`{ channelId, guildId, lastMessageId }`) lives in the kit's `trigger_cursors`. The first
  poll, or a poll after the workflow is re-enabled or changed, starts from the id of
  `enabledAt`, so no message posted before that fires. Each message is reported once
  (`eventKey = message:<id>`, deduplicated by the kit in `trigger_events`), at most 50 a tick,
  and the rest follow on the next ticks. The bot's own messages and system messages (joins,
  pins, boosts) are skipped. `prefix` is case-sensitive, and leading spaces are ignored. A 429
  pauses the trigger for Discord's `retry_after`.
- **send_message** and **send_dm** send with `allowed_mentions: { parse: [] }`: a trigger's text
  containing `@everyone` or a role pings nobody. Content over 2000 characters fails, it is never
  cut. Each send carries a `nonce` derived from `runId + attempt + nodeId` with
  `enforce_nonce`, so a try repeated after a crash returns the message already posted instead
  of posting it twice. The kit's `job_results` handles the rest of redeliveries (ADR-0024).

## Discord bot

Do this once per deployment, with a Discord account that can manage the team's server.

1. On the [Developer Portal](https://discord.com/developers/applications), **New Application**,
   named e.g. `AREA`.
2. **Bot** tab: **Reset Token**, then copy it into `DISCORD_BOT_TOKEN` in the root `.env`.
   Never commit it, and never paste it in an issue or a log.
3. Still on **Bot**: turn on **Message Content Intent**. Without it, `message_posted` reads
   empty messages. Leave **Public Bot** off, so only you can invite it.
4. **OAuth2 → URL Generator**: scope `bot`, permissions **View Channels**, **Send Messages**
   and **Read Message History** (that is `permissions=68608`). Open the generated URL and pick
   the team server:
   `https://discord.com/oauth2/authorize?client_id=<application id>&scope=bot&permissions=68608`
5. Restart the connector: `docker compose up -d connector-discord`. Then
   `pnpm --filter @area/connector-discord dev:channels` should list the server's channels.

For `send_dm`, find a member's id in Discord: **Settings → Advanced → Developer Mode**, then
right-click the member and choose **Copy User ID**.

## Known limits

- **Every AREA user sees the channels of every server the bot is in**, and can read or post in
  them through a workflow. That is intended at the MVP, where AREA serves one company and the
  bot is invited to its server only. Do not invite the bot to a server whose channels some AREA
  users should not reach.
- **DMs** reach only members who share a server with the bot and accept DMs from server members.
  Otherwise the node fails with `dm_closed`.
- **The nonce only covers a few minutes**: Discord forgets a nonce after that. A repeated try
  inside that window is deduplicated, while a re-run (a new `attempt`) posts again, on purpose.
- **A 429's wait** (`retry_after`) pauses a polled trigger until then. For a REAction it is
  only in the error message: `job.result` has no field for it, so the engine's own backoff
  decides when to retry.
- Detection is polling every 30 s: a message is seen within about one interval, not instantly.

## Errors

What a Discord answer becomes in `job.result` (#280). No message carries the token or Discord's
response body.

| Discord answer | Code | Retryable |
| --- | --- | :-: |
| 429 | `rate_limited` (message gives the wait) | yes |
| 5xx, network error, timeout, unreadable body | `discord_unavailable` | yes |
| 401 | `bot_token_invalid` | no |
| 403 with code 50007 | `dm_closed` | no |
| other 403 | `missing_permission` | no |
| 404 | `unknown_target` | no |
| other 4xx | `discord_rejected` | no |
| bad `channel` / `user` / empty `content` | `invalid_parameter` | no |
| `content` over 2000 characters | `content_too_long` | no |

## Environment

| Key                                        | Required | Default      | Read by  |
| ------------------------------------------ | -------- | ------------ | -------- |
| `DISCORD_BOT_TOKEN`                        | yes      |              | app: the bot's token. It refuses to start without one. |
| `DISCORD_API_URL`                          | no       | `https://discord.com/api/v10` | app: only the retry demo changes it |
| `CONNECTOR_DISCORD_DATABASE_URL`           | yes      |              | app: runtime role URL |
| `CONNECTOR_DISCORD_DB_*`                   | no       | see [`@area/db`](../../packages/db/README.md#environment) | app: pool and timeouts |
| `CONNECTOR_DISCORD_BROKER_URL`             | yes      |              | app: `amqp://connector-discord:<password>@rabbitmq:5672/area` |
| `CONNECTOR_DISCORD_MIGRATION_DATABASE_URL` | yes      |              | migrate: owner role URL |
| `PORT`                                     | no       | `3000`       | app      |
| `NODE_ENV`                                 | no       | `production` | app      |
| `LOG_LEVEL`                                | no       | `log`        | app      |
| `HEARTBEAT_INTERVAL_MS`                    | no       | `30000`      | app: how often it tells core it is alive (keep core's `CATALOG_UNAVAILABLE_AFTER_MS` at 3x) |

In Compose, the URLs are built from `CONNECTOR_DISCORD_DB_OWNER_PASSWORD`,
`CONNECTOR_DISCORD_DB_RUNTIME_PASSWORD` and `CONNECTOR_DISCORD_BROKER_PASSWORD` in the root
`.env` (see `compose.yaml`). `.env.example` ships a placeholder `DISCORD_BOT_TOKEN`, so the
stack starts without a bot: every Discord call then fails with `bot_token_invalid`. The app is on
the `default` network as well as `data`, because `data` has no way out to discord.com.
`GET /health` answers `503 degraded` while the broker is not reachable.

## Try it without core

The scripts play `core`'s part on the broker (#285). They need the stack up with
`compose.dev.yaml`, which publishes PostgreSQL and RabbitMQ on `127.0.0.1`, and they read the
root `.env`. Run them from `apps/connector-discord`:

```sh
docker compose -f compose.yaml -f compose.dev.yaml up -d connector-discord   # from the root

pnpm dev:channels                                    # channel ids the bot sees
pnpm dev:tick -- --param channel=<channel id>        # a new trigger, enabled now
# post a message in that channel, then poll again from the same trigger:
pnpm dev:tick -- --param channel=<channel id> --trigger <id printed above>
pnpm dev:tick -- --param channel=<channel id> --param prefix='!bug' --trigger <id>
pnpm dev:job  -- --reaction discord.send_message --param channel=<channel id> --param content='Hello'
pnpm dev:job  -- --reaction discord.send_dm --param user=<user id> --param content='Hello'
```

`dev:tick` prints the `event.detected.v1` messages, and `dev:job` prints the `job.result.v1`,
both read from the connector's outbox. `DEV_BROKER_URL` and `DEV_DATABASE_URL` override the
addresses.

## Retry demo

Shows retries with backoff, a `failed` run and a dead-letter entry without a real outage (#284).
`discord-stub` only runs with the Compose profile `demo` and is never in the default
`docker compose up`. It sits in front of the Discord API: in `ok` mode it forwards every call to
the real Discord, and in `fail` mode it answers `503`. The connector's code does not change,
only its `DISCORD_API_URL` does.

```sh
pnpm --filter @area/connector-discord demo:discord up       # stub on, connector points at it
# run the demo workflow once: the Discord message arrives (stub in ok mode)
pnpm --filter @area/connector-discord demo:discord fail     # Discord "goes down"
# run it again: the discord.send_message node is retried 3 times with backoff, then the node
# and the run are failed and the job is in the dead-letter queue (RabbitMQ UI, or the run API)
pnpm --filter @area/connector-discord demo:discord status   # {"mode":"fail","failed":4}
pnpm --filter @area/connector-discord demo:discord ok       # back up: the next run succeeds
pnpm --filter @area/connector-discord demo:discord down     # connector back on discord.com, stub removed
```

With `compose.dev.yaml` in play, run them with `COMPOSE_FILE=compose.yaml:compose.dev.yaml`.

## Layout

| Path | What goes there |
| --- | --- |
| `src/manifest.ts` | Name, Actions and REActions. Validated at boot. |
| `src/env.ts` | This connector's variables, on top of the base and database ones. |
| `src/discord/api.ts` | The Discord REST client and its error mapping. |
| `src/discord/channels.ts`, `src/options.ts` | The channel picker. |
| `src/actions/message-posted.ts` | `discord.message_posted`. |
| `src/reactions/reactions.ts` | `discord.send_message`, `discord.send_dm`. |
| `src/jobs.consumer.ts` | Handlers of its queue: poll ticks and reaction jobs. |
| `src/db/schema.ts`, `src/db/migrations/` | The kit's tables (outbox, job results, trigger cursors and events); migrations generated by `pnpm db:generate`. |
| `scripts/` | `dev:*` and `demo:discord`. |
| `demo/discord-stub.mjs` | The retry demo's stub. |
| `Dockerfile`, `compose.yaml` | One image for the app and its migrate job; its Compose services. |

## Scripts

```sh
pnpm --filter @area/connector-discord build     # compile to dist/
pnpm --filter @area/connector-discord test      # unit and integration tests (Docker for the integration ones)
pnpm --filter @area/connector-discord test:db   # message_posted and migrations on a real PostgreSQL (Docker)
pnpm --filter @area/connector-discord start     # needs the variables above
pnpm --filter @area/connector-discord migrate   # needs CONNECTOR_DISCORD_MIGRATION_DATABASE_URL
```
