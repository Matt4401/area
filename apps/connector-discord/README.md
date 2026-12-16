# connector-discord

The Discord service of AREA (epic #37, [ADR-0006](../../apps/docs/src/adr/0006-mvp-service-split.md)).
One **AREA bot** reads and posts for every user, with this connector's own token. Users connect
their Discord account (OAuth2) to prove which servers they manage, and reach no other: see
[Who can reach what](#who-can-reach-what).
Shared logic (Nest bootstrap, config, database, broker, outbox relay, `GET /health`, manifest
publication, migrations, poll ticks and reaction jobs) comes from
[`@area/connector-kit`](../../packages/connector-kit). See [Connectors](../../CONTRIBUTING.md#connectors).

## Nodes

| Id | Kind | Parameters | Outputs |
| --- | --- | --- | --- |
| `discord.message_posted` | Action | `channel` (picker), `prefix` (optional, e.g. `!bug`) | `content`, `author`, `authorId`, `messageId`, `url`, `postedAt` |
| `discord.bot_mentioned` | Action | `channel` (picker) | same as `message_posted`; `content` comes without the mention |
| `discord.emoji_added` | Action | `channel` (picker), `emoji` (`✅`, or `:name:` for a server's own) | `emoji`, `count`, then same as `message_posted` |
| `discord.member_joined` | Action | `server` (picker) | `member`, `memberId`, `server`, `joinedAt` |
| `discord.send_message` | REAction | `channel` (picker), `content` | `messageId`, `channelId`, `url` |
| `discord.send_dm` | REAction | `user` (a Discord user id, or `{{ trigger.authorId }}`), `content` | `messageId`, `channelId` |
| `discord.reply_to_message` | REAction | `channel` (picker), `messageId` (e.g. `{{ trigger.messageId }}`), `content` | `messageId` (the reply's), `channelId`, `url` |
| `discord.send_gif` | REAction | `channel` (picker), `gif` (a keyword or an `https://` link), `content` (optional) | `messageId`, `channelId`, `url`, `gifUrl` |
| `discord.send_rich_message` | REAction | `channel` (picker), `title`, and optional `content`, `color`, `link`, `image` | `messageId`, `channelId`, `url` |
| `discord.pin_message` | REAction | `channel` (picker), `messageId` (e.g. `{{ trigger.messageId }}`) | `messageId`, `channelId` |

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
- **bot_mentioned** reads the channel the same way. It also accepts a mention of the role Discord
  creates for the bot, which has the same name in the `@` menu. A plain reply to the bot is not a
  mention.
- **emoji_added** compares the channel's 100 latest messages at each poll with those that already
  had the emoji, because Discord gives no date for a reaction. It fires once per message
  (`eventKey = emoji:<emoji>:<message id>`), ignores the bot's own emoji, and counts an emoji put
  on a message of the bot, so people can approve what a workflow posted. On the first poll, older
  messages that have the emoji are taken as already done.
- **member_joined** reads the welcome messages Discord posts in the server's system channel:
  listing members would need a privileged intent. Without them it fails with
  `welcome_messages_off`, visible in the connector's logs. Bots that join are ignored.
- **reply_to_message** does not notify the author of the message. It fails with
  `discord_rejected` when the message was deleted.
- **send_gif** posts a link as text and Discord shows its preview. A keyword is searched on KLIPY
  (see [GIF search](#gif-search)); the pick depends on the run, not on chance, so a repeated try
  posts the same GIF.
- **The messages the bot sends** (text, GIF or card) go out with `allowed_mentions: { parse: [] }`: a trigger's text
  containing `@everyone` or a role pings nobody. Text over Discord's
  limit (2000 characters, or 256 for a card's title and 4096 for its text) fails, it is never
  cut. Each send carries a `nonce` derived from `runId + attempt + nodeId` with
  `enforce_nonce`, so a try repeated after a crash returns the message already posted instead
  of posting it twice. The kit's `job_results` handles the rest of redeliveries (ADR-0024).

## Who can reach what

The bot is in the servers of many users and sees them all, so its own access proves nothing.
`DiscordAccess` ([`src/discord/access.ts`](src/discord/access.ts)) runs before **every** poll and
**every** REAction, and behind the pickers, with the token of the workflow's owner:

| The node names | Allowed when |
| --- | --- |
| a `channel` | its server is one the user manages |
| a `server` | the user manages it |
| a `user` (direct message) | they are a member of a server the user manages and the bot is in |

"Manages" means owner, **Administrator** or **Manage Server**. Being a member is not enough: the
bot may see channels that member does not. Anything else fails with `server_not_allowed`, and a
node that names none of the three is refused. A user's servers are kept in memory for 60 s, so
losing the permission takes effect within a minute. A new node must name its target with one of
these three parameters; a test checks it. The kit runs the check (`@NodeGuard`), so a new node
cannot skip it.

## Discord bot

The full setup guide, with troubleshooting, is on the docs site:
[Discord connector](../docs/src/connectors/discord.md).

Do this once per deployment.

1. On the [Developer Portal](https://discord.com/developers/applications), **New Application**,
   named e.g. `AREA`.
2. **Bot** tab: **Reset Token**, then copy it into `DISCORD_BOT_TOKEN` in the root `.env`.
   Never commit it, and never paste it in an issue or a log.
3. Still on **Bot**: turn on **Message Content Intent**. Without it, `message_posted` reads
   empty messages. Turn **Public Bot** on: users add the bot to their own servers.
4. **OAuth2** page: add the redirect `<PUBLIC_URL>/api/connections/discord/callback`, then copy
   the client id and secret into `OAUTH_DISCORD_CLIENT_ID` and `OAUTH_DISCORD_CLIENT_SECRET`, and
   add `discord.com` to `OAUTH_ALLOWED_HOSTS`. `core` reads them, not this connector.
5. Restart both: `docker compose up -d core connector-discord`.
6. In AREA, **Services → Discord → Connect**. Discord's page asks which server to add the bot to,
   with the permissions **View Channels**, **Send Messages**, **Read Message History**,
   **Embed Links** (GIFs and cards) and **Pin Messages** (`permissions=2251799813770240`). Then
   `pnpm --filter @area/connector-discord dev:channels` should list its channels.

To add the bot to another server, open
`https://discord.com/oauth2/authorize?client_id=<application id>&scope=bot&permissions=2251799813770240`.

For `send_dm`, find a member's id in Discord: **Settings → Advanced → Developer Mode**, then
right-click the member and choose **Copy User ID**.

## GIF search

Optional. Without it, `send_gif` still posts GIF links, and a keyword fails with
`gif_search_not_configured`.

1. Create a free key on the [KLIPY partner panel](https://klipy.com/developers).
2. Put it in `KLIPY_API_KEY` in the root `.env`, then `docker compose up -d connector-discord`.

A test key allows 100 searches an hour for the whole deployment. Results are filtered at KLIPY's
strictest level. Why KLIPY: Tenor closed its API in June 2026, and GIPHY requires its API to be
called from the user's own device, which a connector running with no client open cannot do.

## Known limits

- **A server's managers reach every channel the bot sees there**, even one hidden from them. Keep
  the bot out of channels they should not read.
- **Discord reviews bots in 100 servers or more**, and then has to approve Message Content Intent.
- **DMs** reach only members of a server the user manages, who accept DMs from server members.
  Otherwise the node fails with `server_not_allowed` or `dm_closed`.
- **emoji_added** does not say who added the emoji, and misses one added to a message older than
  the 100 latest.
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
| 401 on the bot token | `bot_token_invalid` | no |
| 401 on the user's token | `token_revoked`; the connection shows as revoked | no |
| the target is outside the servers the user manages | `server_not_allowed` | no |
| the user has not connected Discord | `token_not_connected` | no |
| 403 with code 50007 | `dm_closed` | no |
| other 403 | `missing_permission` | no |
| 404 | `unknown_target` | no |
| 400 with code 30003 | `pins_full` | no |
| other 4xx | `discord_rejected` | no |
| bad id, link, color or emoji, or a required text left empty | `invalid_parameter` | no |
| a text over its limit | `content_too_long` | no |
| KLIPY: 429 | `gif_search_limited` | yes |
| KLIPY: 5xx, network error, timeout | `gif_search_unavailable` | yes |
| KLIPY: no key set / key refused / nothing found | `gif_search_not_configured` / `gif_search_refused` / `gif_not_found` | no |

## Environment

| Key                                        | Required | Default      | Read by  |
| ------------------------------------------ | -------- | ------------ | -------- |
| `DISCORD_BOT_TOKEN`                        | yes      |              | app: the bot's token. It refuses to start without one. |
| `DISCORD_API_URL`                          | no       | `https://discord.com/api/v10` | app: only the retry demo changes it |
| `KLIPY_API_KEY`                            | no       |              | app: GIF search by keyword ([GIF search](#gif-search)) |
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
the `default` network as well as `data`, because `data` has no way out to discord.com and
api.klipy.com.
`GET /health` answers `503 degraded` while the broker is not reachable.

## Try it without core

The scripts play `core`'s part on the broker (#285). They need the stack up with
`compose.dev.yaml`, which publishes PostgreSQL and RabbitMQ on `127.0.0.1`, and they read the
root `.env`. Run them from `apps/connector-discord`:

```sh
docker compose -f compose.yaml -f compose.dev.yaml up -d connector-discord   # from the root

pnpm dev:channels                                    # channel ids the bot sees
pnpm dev:tick -- --user <user id> --param channel=<channel id>        # a new trigger, enabled now
# post a message in that channel, then poll again from the same trigger:
pnpm dev:tick -- --user <user id> --param channel=<channel id> --trigger <id printed above>
pnpm dev:tick -- --user <user id> --param channel=<channel id> --param prefix='!bug' --trigger <id>
pnpm dev:job  -- --user <user id> --reaction discord.send_message --param channel=<channel id> --param content='Hello'
pnpm dev:tick -- --user <user id> --action discord.emoji_added --param channel=<channel id> --param emoji=✅
pnpm dev:job  -- --user <user id> --reaction discord.send_gif --param channel=<channel id> --param gif=party
pnpm dev:job  -- --user <user id> --reaction discord.send_dm --param user=<discord member id> --param content='Hello'
```

`<user id>` is the AREA user who connected Discord: the nodes only reach the servers they manage.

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
| `src/discord/channels.ts`, `src/options.ts` | The channel and server pickers. |
| `src/gifs/klipy.ts` | The GIF search. |
| `src/actions/messages.ts` | Reading new messages, shared by the Actions. |
| `src/actions/*.ts` | One file per Action. |
| `src/reactions/reactions.ts` | Every REAction. |
| `src/nodes.module.ts` | Providers of its nodes. The kit consumes the queue, runs `DiscordAccess` (`@NodeGuard`) first, then the node. |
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
