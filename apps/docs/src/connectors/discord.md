# Discord connector

> **In short:** `connector-discord` lets workflows react to what happens on a Discord server (messages, mentions, emojis, new members) and act on it (post messages, GIFs and cards, reply, pin, send direct messages). **One AREA bot** acts for every user: you create it once per AREA deployment. Each user connects their Discord account and adds the bot to their server, and their workflows only reach **the servers they manage**.

## What it offers

| Kind | Node | What it does |
| :-- | :-- | :-- |
| Action | **Message posted** (`discord.message_posted`) | A message is posted in a channel, optionally only when it starts with a prefix such as `!bug`. |
| Action | **Bot mentioned** (`discord.bot_mentioned`) | Someone writes `@Area` in a channel. The message comes without the mention. |
| Action | **Emoji added to a message** (`discord.emoji_added`) | One of the channel's 100 latest messages gets a given emoji. Starts once per message. |
| Action | **Member joined** (`discord.member_joined`) | Someone joins the server. |
| REAction | **Send a message** (`discord.send_message`) | The bot posts in a channel. |
| REAction | **Send a direct message** (`discord.send_dm`) | The bot writes to a member in private. |
| REAction | **Reply to a message** (`discord.reply_to_message`) | The bot answers a message of a channel, without notifying its author. |
| REAction | **Send a GIF** (`discord.send_gif`) | Posts a GIF found by keyword, or the one behind a link. |
| REAction | **Send a rich message** (`discord.send_rich_message`) | Posts a card with a title, a text, a color, a link and an image. |
| REAction | **Pin a message** (`discord.pin_message`) | Pins a message of a channel. |

Channels and servers are picked in the Builder from the servers you manage and the bot is in. To reply to the message that started the workflow, or to pin it, pick the same channel and insert `{{ trigger.messageId }}`. The keys each node publishes are listed in the [connector's README](https://github.com/Matt4401/area/tree/main/apps/connector-discord#nodes).

Actions are found by **polling** every 30 seconds ([ADR-0025](/adr/0025-hooks-polling-and-event-identification)): only what happens after a workflow is enabled fires, and each event fires once. The bot's own messages never start a workflow, so a workflow that answers in the channel it watches cannot loop on itself.

### Example workflows

| When | Then |
| :-- | :-- |
| **Message posted** starting with `!bug` | Create a GitHub issue, then **Reply to a message** with its link |
| **Emoji added** ✅ on a request | **Send a direct message** to its author: approved |
| **Member joined** | **Send a direct message** to `{{ trigger.memberId }}` with the onboarding links |
| **Release published** (GitHub) | **Send a rich message** with the notes, then **Pin a message** |
| **Bot mentioned** | **Send a GIF** |

## Who can reach what

The bot acts, but the connected Discord account decides where. AREA checks it each time a workflow reads or posts, not only when you pick a channel:

- **Channels and servers**: only in servers where you are the owner or have **Administrator** or **Manage Server**. Being a member is not enough.
- **Direct messages**: only to members of those servers.

Messages are posted under the bot's name: Discord does not let an app post as a user.

## Set up the bot

Create **one Discord application per AREA deployment**: a local one for development, another for each server, since the redirect URI differs. To test on your own, create a private server: in Discord, **+ → Create My Own**.

### What you need

| Item | Value | Where it goes |
| :-- | :-- | :-- |
| Bot token | shown once on the app's **Bot** page | `DISCORD_BOT_TOKEN` in the root `.env`, never committed |
| Client ID | shown on the app's **OAuth2** page | `OAUTH_DISCORD_CLIENT_ID` in the root `.env` |
| Client secret | generated on the app's **OAuth2** page | `OAUTH_DISCORD_CLIENT_SECRET` in the root `.env`, never committed |
| KLIPY key (optional) | created on the KLIPY partner panel | `KLIPY_API_KEY` in the root `.env`, never committed |

### 1. Create the bot

On the [Developer Portal](https://discord.com/developers/applications), **New Application**, then:

| Page | Setting | Value |
| :-- | :-- | :-- |
| **Bot** | Public Bot | On, so users can add it to their own servers |
| **Bot** | Requires OAuth2 Code Grant | Off |
| **Bot** | Message Content Intent | On. Without it, the bot reads empty messages |
| **OAuth2** | Redirects | `<PUBLIC_URL>/api/connections/discord/callback`, e.g. `http://localhost/api/connections/discord/callback` |

The redirect must match exactly: same scheme, same port, no `/` at the end. Click **Save Changes**, or Discord does not keep it.

### 2. Get the credentials

On the **Bot** page, **Reset Token**, then copy it at once: Discord shows it only once. It gives full control of the bot. If it leaks, reset it.

On the **OAuth2** page, copy the **Client ID**, then **Reset Secret** and copy the **Client Secret**. It is not the bot token: resetting one leaves the other unchanged.

### 3. Configure AREA

In the root `.env`, or in your host's environment variables:

```bash
DISCORD_BOT_TOKEN=<bot token>
OAUTH_DISCORD_CLIENT_ID=<client id>
OAUTH_DISCORD_CLIENT_SECRET=<client secret>
# Keep the hosts already listed and add discord.com:
OAUTH_ALLOWED_HOSTS=github.com,accounts.google.com,oauth2.googleapis.com,discord.com
KLIPY_API_KEY=<klipy key, or empty>
```

Then start `core` and the connector again:

```bash
docker compose -f compose.yaml -f compose.dev.yaml up -d core connector-discord
```

### 4. Connect an account

In AREA, **Services → Discord → Connect**. On Discord's page, pick the server to add the bot to and authorize. Back on AREA, Discord shows **Connected** and the server's channels are in the Builder.

The bot gets the five permissions the nodes need:

| Permission | Needed by |
| :-- | :-- |
| View Channels, Read Message History | every Action, replies |
| Send Messages | every REAction that posts in a channel |
| Embed Links | GIFs and rich messages |
| Pin Messages | **Pin a message** |

To add the bot to another server you manage, open this link with your Client ID:

```text
https://discord.com/oauth2/authorize?client_id=<client id>&scope=bot&permissions=2251799813770240
```

The bot shows as offline in the member list. That is normal: it calls Discord's REST API and holds no permanent connection.

### 5. Turn on GIF search (optional)

**Send a GIF** posts `https://` links without any key. To search by keyword, create a free key on [KLIPY](https://klipy.com/developers). A test key allows 100 searches an hour for the whole deployment. Results are filtered at KLIPY's strictest level.

Why KLIPY: Tenor closed its API in June 2026, and GIPHY requires its API to be [called from the user's own device](https://developers.giphy.com/docs/api/), which a connector running with no client open cannot do. KLIPY's documentation does not mention calls from a server, for or against.

### Changing permissions later

A bot keeps the permissions it was invited with. When a new node needs another one, open the invite link again with the new number and pick the same server: nothing is lost.

## Troubleshooting

| Symptom | Cause | Fix |
| :-- | :-- | :-- |
| "Not available on this server yet" in **Services** | `core` has no Discord client ID or secret, or `discord.com` is not in `OAUTH_ALLOWED_HOSTS` | Set them, restart `core` |
| Discord shows "Invalid OAuth2 redirect_uri" | The redirect is missing, was not saved, or does not match `PUBLIC_URL` | On the **OAuth2** page of the app whose Client ID is in `.env`, add `<PUBLIC_URL>/api/connections/discord/callback` and **Save Changes**, then click **Connect** again. Nothing to restart |
| Users cannot add the bot to their server | Public Bot is off | Turn it on, on the **Bot** page |
| Discord is missing from the Builder | The connector is not running | Check `docker compose logs connector-discord` |
| The channel list is empty | The bot is on no server you manage, or sees none of its channels | Add it to one (step 4), or give it access to the channel |
| A workflow never starts | It is disabled, the message is older than its activation, or Message Content Intent is off | Enable it, post a new message, check the **Bot** page |
| **Member joined** never starts, the logs say `welcome_messages_off` | The server posts no welcome message | In the server's settings, choose a system messages channel and turn on welcome messages |
| A job fails with `token_not_connected` or `token_revoked` | The workflow's owner has not connected Discord, or removed the app | Connect Discord in **Services** |
| A job fails with `server_not_allowed` | The channel or member is not in a server the workflow's owner manages | Pick another one, or get **Manage Server** there |
| A job fails with `bot_token_invalid` | The token is wrong or was reset | Copy a new one to `.env`, start the connector again |
| A job fails with `missing_permission` | The bot was invited without it, or the channel denies it | Open the invite link again, check the channel's permissions |
| A job fails with `dm_closed` | The member refuses direct messages from server members | Only the member can change it |
| A job fails with `gif_search_not_configured` | A keyword was used without a KLIPY key | Set `KLIPY_API_KEY`, or use a link |

Every error code is in the [connector's README](https://github.com/Matt4401/area/tree/main/apps/connector-discord#errors).

## Limits

- A server's managers reach every channel the bot sees there, even one hidden from them. Keep the bot out of channels they should not read. Losing **Manage Server** takes effect within a minute.
- Discord reviews bots in 100 servers or more.
- An event is seen within one polling interval (30 s), not at once. At most 50 events leave per poll; the rest come on the next polls.
- **Emoji added** watches the channel's 100 latest messages and does not say who added the emoji.
- **Member joined** reads Discord's welcome messages. Members who leave, voice activity and online status cannot be detected: they need a permanent connection to Discord.
- Nothing the bot posts notifies anyone: `@everyone`, roles and members stay plain text. A text over Discord's limit (2000 characters, 4096 in a card) is refused, never cut.

To try the connector without the scheduler and the engine, see `dev:tick` and `dev:job` in the [connector's README](https://github.com/Matt4401/area/tree/main/apps/connector-discord#try-it-without-core).
