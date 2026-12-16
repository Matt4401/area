# Gmail connector

> **In short:** the Gmail connector (`apps/connector-gmail`) starts a workflow when an email arrives, and sends or answers email for the user. Users connect their Google account through `core` (OAuth2, [ADR-0023](/adr/0023-delegated-credentials)). The connector never stores a token: it asks `credentials` for one each time it acts. It talks to `core` only through RabbitMQ ([ADR-0008](/adr/0008-message-broker)) and polls Gmail, because there is no push notification at the MVP ([ADR-0025](/adr/0025-hooks-polling-and-event-identification)).

## What it offers

### Action

| Id | When it fires | Parameter | Publishes |
| :-- | :-- | :-- | :-- |
| `gmail.email_received` | A new email arrives in the mailbox, polled every 60 s | `label`, optional: picked from the user's labels. Empty means **Inbox**. | see below |

| Output | Type | Content |
| :-- | :-- | :-- |
| `subject` | string | The `Subject` header |
| `from` | string | The `From` header, e.g. `Jane Doe <jane@example.com>` |
| `to` | string | The `To` header |
| `snippet` | string | Gmail's short preview of the body |
| `bodyText` | string | The plain text part of the body, first 8 KB. Empty for an HTML-only email. |
| `messageId` | string | Gmail's id of the email, used by **Reply to an email** |
| `threadId` | string | Gmail's id of the conversation |
| `url` | string | A link that opens the email in Gmail |
| `receivedAt` | datetime | When Gmail received it |
| `hasAttachments` | boolean | Whether the email carries a file |

- **Exactly once.** Each email is one event, keyed `message:<id>`. A replayed poll publishes nothing again.
- **No backlog.** When a workflow is enabled, the first poll only records where the mailbox is. The emails already in it never start a run.
- **Label picker.** The picker lists Inbox first, then the other system labels (Important, Starred, Sent, categories, and so on), then the user's labels by name. Drafts and Chat are not offered, because every draft autosave counts as a new message.

### REActions

| Id | What it does | Parameters | Publishes |
| :-- | :-- | :-- | :-- |
| `gmail.send_email` | Sends a plain text email from the user's account | `to`: 1 to 10 addresses separated by commas. `subject`. `body` (plain text). | `messageId`, `threadId` |
| `gmail.reply_to_email` | Answers the sender of an email in the same conversation | `messageId`: usually `{{ trigger.messageId }}`. `body` (plain text). | `messageId`, `threadId` |

The reply goes to the email's `Reply-To`, or to its `From` when there is none. The subject becomes `Re: <subject>`, and the `In-Reply-To` and `References` headers let every mail client show it in the same thread.

### Example workflow

Acknowledge every customer request that arrives under a label:

1. **Action**: Gmail, *Email received*, label `Customers`.
2. **REAction**: Gmail, *Reply to an email*. `messageId` is `{{ trigger.messageId }}`, and `body` is `Hello, we received your message "{{ trigger.subject }}" and will answer within a day.`

## How to set up the connector

The connector itself needs no secret. One Google OAuth client is set up once per deployment and read by `core`.

### 1. Create the Google OAuth client

In the [Google Cloud console](https://console.cloud.google.com/):

1. Create or pick a project, then enable the **Gmail API** (APIs & Services, Library).
2. **OAuth consent screen**:
   - user type **External**, publishing status **Testing**;
   - add every team member who will connect Gmail as a **test user**;
   - add the scopes `https://www.googleapis.com/auth/gmail.readonly` and `https://www.googleapis.com/auth/gmail.send`.
3. **Credentials, Create credentials, OAuth client ID**:
   - type **Web application**;
   - authorized redirect URI `<PUBLIC_URL>/api/connections/gmail/callback`, for example `http://localhost/api/connections/gmail/callback` in local.

The Gmail scopes are *restricted*. Google has not verified this app, so only test users can consent. See [Limits](#limits).

### 2. Give the client to core

Add these to the root `.env`, then recreate `core` (`docker compose up -d core`):

```sh
OAUTH_GMAIL_CLIENT_ID=<id>.apps.googleusercontent.com
OAUTH_GMAIL_CLIENT_SECRET=<secret>
# Let core call Google's OAuth endpoints (keep the hosts already listed).
OAUTH_ALLOWED_HOSTS=github.com,accounts.google.com,oauth2.googleapis.com
```

| Variable | Read by | Role |
| :-- | :-- | :-- |
| `OAUTH_GMAIL_CLIENT_ID`, `OAUTH_GMAIL_CLIENT_SECRET` | `core` | The OAuth client from step 1 |
| `CONNECTOR_GMAIL_DB_OWNER_PASSWORD`, `CONNECTOR_GMAIL_DB_RUNTIME_PASSWORD`, `CONNECTOR_GMAIL_BROKER_PASSWORD` | Compose | The connector's own database and broker users |
| `GMAIL_API_URL` | connector | Optional. Only tests and local fakes change it. |

### 3. Start the connector

The connector is part of the Compose stack (`apps/connector-gmail/compose.yaml`, pulled in by `compose.base.yaml`):

```sh
docker compose up -d connector-gmail
```

Its bootstrap services create its database, roles and queues, and its migrate job applies its migrations. Then the app publishes its manifest to `core`, and Gmail appears on the web client's **Services** page with *1 Action* and *2 REActions*.

### 4. Connect a Google account

On the web client, open **Services**, expand **Gmail** and choose **Connect Gmail**. Sign in with a test user's Google account and accept both permissions. The manifest asks Google for offline access (`access_type=offline`, `prompt=consent`). So `credentials` gets a refresh token, renews the one-hour access token on demand, and the connection keeps working after an hour.

### 5. Check it without the engine

Two scripts play `core`'s part on the broker and print what the connector answers. With the stack running and its host ports open (`compose.dev.yaml`):

```sh
# First tick: records where the mailbox is and publishes nothing.
pnpm --filter @area/connector-gmail dev:tick -- --user <AREA user id>
# Send an email to that mailbox, then tick again with the printed --trigger and --since:
pnpm --filter @area/connector-gmail dev:tick -- --user <AREA user id> --trigger <id> --since <time>

pnpm --filter @area/connector-gmail dev:job -- --user <AREA user id> --reaction gmail.send_email \
  --param to=you@example.com --param subject=Hello --param body='Sent from AREA'
```

The connector's README covers the scripts and their variables.

## Errors

A failed REAction tells the engine whether a retry can succeed. The poll of a trigger applies the same rules, and the next tick is its retry.

| Gmail answer | Code | Retried |
| :-- | :-- | :-- |
| 429, or 403 `rateLimitExceeded` / `userRateLimitExceeded` | `rate_limited` | yes. A trigger also pauses polling (`Retry-After`, else 60 s). |
| 5xx, network error, timeout | `gmail_unavailable` | yes |
| 401 | `token_revoked` | no. The connection shows as revoked, and the user reconnects. |
| 403 `insufficientPermissions` / `accessNotConfigured` | `gmail_forbidden` | no. A scope or the Gmail API is missing. |
| 404 | `not_found` | no. For example, the email to reply to was deleted. |
| other 4xx | `gmail_rejected` | no |
| line break in `to` or `subject` | `invalid_header` | no |
| an address that is not a plain `name@domain` | `invalid_recipient` | no |

Error messages never contain the token, an email address or Gmail's response.

## Security

An email is written by someone outside the team, and its content flows into later nodes:

- Only the plain text part is read. The HTML is never rendered, and no part of an email (address, subject, body) is logged.
- Trigger data cannot add recipients. A line break in `to` or `subject` is refused, so `{{ trigger.subject }}` cannot inject a hidden `Bcc:` header. Addresses must be plain `name@domain`, and a reply keeps only well-formed `<id@host>` values from the original's headers.
- The connector asks for the two narrowest scopes that cover its nodes: read the mailbox, send as the user. It cannot delete or modify email.

## Limits

- **Only test users can connect.** The restricted scopes are not verified by Google, which is out of scope for the MVP. While the app is in testing mode, Google expires the refresh token after **7 days**, and the user then reconnects.
- **An email can be sent twice.** A redelivered job never calls Gmail again. But Gmail's send has no idempotency key: if the connector crashes between Gmail's answer and saving the result, a retry sends the email a second time.
- **Emails can be missed after a week off.** Gmail keeps its change history for about a week. If a trigger has not been polled for longer than that, it restarts from now, and the emails received in between never start a run.
- No attachments, no HTML body and no push notifications (Pub/Sub) at the MVP.

## Code

The code lives in `apps/connector-gmail`. Its `README.md` describes the layout, the environment and the dev scripts.
