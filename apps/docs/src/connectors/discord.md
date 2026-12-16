# Discord connector

> **In short:** `connector-discord` lets workflows react to what happens on a Discord server (messages, mentions, emojis, new members) and act on it (post messages, GIFs and cards, reply, pin, send direct messages). **One AREA bot** acts for every user: you create it once per AREA deployment and invite it to your server, and nobody connects a Discord account.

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

Channels and servers are picked in the Builder from the ones the bot sees. To reply to the message that started the workflow, or to pin it, pick the same channel and insert `{{ trigger.messageId }}`. The keys each node publishes are listed in the [connector's README](https://github.com/Matt4401/area/tree/main/apps/connector-discord#nodes).

Actions are found by **polling** every 30 seconds ([ADR-0025](/adr/0025-hooks-polling-and-event-identification)): only what happens after a workflow is enabled fires, and each event fires once. The bot's own messages never start a workflow, so a workflow that answers in the channel it watches cannot loop on itself.

### Example workflows

| When | Then |
| :-- | :-- |
| **Message posted** starting with `!bug` | Create a GitHub issue, then **Reply to a message** with its link |
| **Emoji added** ✅ on a request | **Send a direct message** to its author: approved |
| **Member joined** | **Send a direct message** to `{{ trigger.memberId }}` with the onboarding links |
| **Release published** (GitHub) | **Send a rich message** with the notes, then **Pin a message** |
| **Bot mentioned** | **Send a GIF** |

## Set up the bot

Create **one bot per AREA deployment**. You need a Discord account that can manage the server the bot joins. To test on your own, create a private server: in Discord, **+ → Create My Own**.

### What you need

| Item | Value | Where it goes |
| :-- | :-- | :-- |
| Bot token | shown once on the app's **Bot** page | `DISCORD_BOT_TOKEN` in the root `.env`, never committed |
| Application ID | shown on the app's **General Information** page | the invite link only |
| KLIPY key (optional) | created on the KLIPY partner panel | `KLIPY_API_KEY` in the root `.env`, never committed |

### 1. Create the bot

On the [Developer Portal](https://discord.com/developers/applications), **New Application**, then:

| Page | Setting | Value |
| :-- | :-- | :-- |
| **Installation** | Install Link | **None**, or Discord refuses to make the bot private |
| **Bot** | Public Bot | Off, so only you can invite it |
| **Bot** | Message Content Intent | On. Without it, the bot reads empty messages |

### 2. Get the token

On the **Bot** page, **Reset Token**, then copy it at once: Discord shows it only once. It gives full control of the bot. If it leaks, reset it.

### 3. Invite the bot

Open this link with your Application ID, pick the server and authorize:

```text
https://discord.com/oauth2/authorize?client_id=<application id>&scope=bot&permissions=2251799813770240
```

The number is the sum of the five permissions the nodes need:

| Permission | Needed by |
| :-- | :-- |
| View Channels, Read Message History | every Action, replies |
| Send Messages | every REAction that posts in a channel |
| Embed Links | GIFs and rich messages |
| Pin Messages | **Pin a message** |

The bot shows as offline in the member list. That is normal: it calls Discord's REST API and holds no permanent connection.

### 4. Configure AREA

In the root `.env`:

```bash
DISCORD_BOT_TOKEN=<bot token>
KLIPY_API_KEY=<klipy key, or empty>
```

Then start the connector again:

```bash
docker compose -f compose.yaml -f compose.dev.yaml up -d connector-discord
```

Discord has nothing to connect in **Services**: its nodes are in the Builder right away.

### 5. Turn on GIF search (optional)

**Send a GIF** posts `https://` links without any key. To search by keyword, create a free key on [KLIPY](https://klipy.com/developers). A test key allows 100 searches an hour for the whole deployment. Results are filtered at KLIPY's strictest level.

Why KLIPY: Tenor closed its API in June 2026, and GIPHY requires its API to be [called from the user's own device](https://developers.giphy.com/docs/api/), which a connector running with no client open cannot do. KLIPY's documentation does not mention calls from a server, for or against.

### Changing permissions later

A bot keeps the permissions it was invited with. When a new node needs another one, open the invite link again with the new number and pick the same server: nothing is lost.

## Troubleshooting

| Symptom | Cause | Fix |
| :-- | :-- | :-- |
| "A private application cannot have a default authorization link" on the portal | Public Bot is off while an install link is set | **Installation → Install Link → None**, save, then turn Public Bot off |
| Discord is missing from the Builder | The connector is not running | Check `docker compose logs connector-discord` |
| The channel list is empty | The bot is on no server, or sees none of its channels | Invite it (step 3), or give it access to the channel |
| A workflow never starts | It is disabled, the message is older than its activation, or Message Content Intent is off | Enable it, post a new message, check the **Bot** page |
| **Member joined** never starts, the logs say `welcome_messages_off` | The server posts no welcome message | In the server's settings, choose a system messages channel and turn on welcome messages |
| A job fails with `bot_token_invalid` | The token is wrong or was reset | Copy a new one to `.env`, start the connector again |
| A job fails with `missing_permission` | The bot was invited without it, or the channel denies it | Open the invite link again, check the channel's permissions |
| A job fails with `dm_closed` | The member refuses direct messages from server members | Only the member can change it |
| A job fails with `gif_search_not_configured` | A keyword was used without a KLIPY key | Set `KLIPY_API_KEY`, or use a link |

Every error code is in the [connector's README](https://github.com/Matt4401/area/tree/main/apps/connector-discord#errors).

## Limits

- **Every AREA user sees the channels of every server the bot is in**, and can read or post there through a workflow. Invite it only to your company's server.
- An event is seen within one polling interval (30 s), not at once. At most 50 events leave per poll; the rest come on the next polls.
- **Emoji added** watches the channel's 100 latest messages and does not say who added the emoji.
- **Member joined** reads Discord's welcome messages. Members who leave, voice activity and online status cannot be detected: they need a permanent connection to Discord.
- Nothing the bot posts notifies anyone: `@everyone`, roles and members stay plain text. A text over Discord's limit (2000 characters, 4096 in a card) is refused, never cut.

To try the connector without the scheduler and the engine, see `dev:tick` and `dev:job` in the [connector's README](https://github.com/Matt4401/area/tree/main/apps/connector-discord#try-it-without-core).
