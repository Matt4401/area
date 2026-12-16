# GitHub connector

> **In short:** `connector-github` lets workflows react to what happens on GitHub (new issues and pull requests, failed CI runs, releases) and act on it (open, label, assign, comment on and close issues, request reviews). Users connect their GitHub account through a **GitHub App** that you register once per AREA deployment ([ADR-0023](/adr/0023-delegated-credentials)). The connector never stores a token: it asks `credentials` for one each time it calls GitHub.

## What it offers

| Kind | Node | What it does |
| :-- | :-- | :-- |
| Action | **Issue opened** (`github.issue_opened`) | A new issue is opened on a repository (pull requests excluded). |
| Action | **Pull request opened** (`github.pull_request_opened`) | A new pull request is opened, drafts included. |
| Action | **Workflow run failed** (`github.workflow_run_failed`) | A GitHub Actions run ends in failure, on every branch or on one. |
| Action | **Release published** (`github.release_published`) | A release is published (drafts fire when they are published). |
| REAction | **Add a label** (`github.add_label`) | Adds a label to an issue or a pull request. |
| REAction | **Assign someone** (`github.assign`) | Assigns an issue or a pull request to a member. |
| REAction | **Comment** (`github.comment`) | Comments on an issue or a pull request. |
| REAction | **Create an issue** (`github.create_issue`) | Opens an issue with a title, a description and labels. |
| REAction | **Close an issue** (`github.close_issue`) | Closes an issue or a pull request, with an optional comment. |
| REAction | **Request a review** (`github.request_review`) | Asks a member to review a pull request. |

Every node works on a **repository**, picked in the Builder from the repositories the GitHub App is installed on. The issue and pull request numbers are text fields, so a REAction can act on the item that started the workflow: insert `{{ trigger.number }}`. The keys each node publishes are listed in the [connector's README](https://github.com/Matt4401/area/tree/main/apps/connector-github#what-it-offers).

Actions are found by **polling** every 60 seconds ([ADR-0025](/adr/0025-hooks-polling-and-event-identification)): only what happens after a workflow is enabled fires, each event fires once, and an unchanged repository costs no rate limit.

### Example workflows

| When | Then |
| :-- | :-- |
| A client email arrives (Gmail) | **Create an issue** with its subject and body, then post in a Discord channel |
| **Workflow run failed** on `main` | Alert the team on Discord with the run's link, and **Create an issue** |
| **Pull request opened** | **Request a review** from the lead, **Add a label** `to review` |
| **Release published** | Email the release notes to clients, announce it on Discord |
| **Issue opened** whose title contains `bug` | **Add a label** `bug`, **Assign someone**, **Comment** to thank the reporter |

## Set up the GitHub App

GitHub is connected through a GitHub App, not an OAuth App: its permissions are set on the app, user tokens expire after 8 hours and are refreshed by `credentials` ([ADR-0023](/adr/0023-delegated-credentials)). Register **one app per AREA deployment**: a local one for development, another for each server, since the callback URL differs. Do not reuse an app that serves something else (for example a deployment tool): changing its permissions or URLs could break it.

### What you need

| Item | Value | Where it goes |
| :-- | :-- | :-- |
| GitHub App | registered under your account or organization | GitHub settings only |
| Client ID | shown on the app's page | `OAUTH_GITHUB_CLIENT_ID` in the root `.env` |
| Client secret | generated once on the app's page | `OAUTH_GITHUB_CLIENT_SECRET` in the root `.env`, never committed |
| Install URL | `https://github.com/apps/<app slug>/installations/new`; the slug is at the end of the app's **Public link** | `OAUTH_GITHUB_INSTALL_URL` in the root `.env` |
| Installation | the app installed by each user on the repositories their workflows will use | GitHub only |

### 1. Register the app

In GitHub, **Settings → Developer settings → GitHub Apps → New GitHub App**:

| Setting | Value |
| :-- | :-- |
| GitHub App name | Unique on GitHub, e.g. `area-dev-<your login>` |
| Homepage URL | Your `PUBLIC_URL`, e.g. `http://localhost` |
| Callback URL (**Redirect URI**) | `<PUBLIC_URL>/api/connections/github/callback`, e.g. `http://localhost/api/connections/github/callback` |
| Expire user authorization tokens | On, when the setting is shown (expiring tokens are the default for new apps) |
| Request user authorization (OAuth) during installation | Off |
| Setup URL | `<PUBLIC_URL>/services`, with **Redirect on update** on: GitHub sends users back to AREA once they chose their repositories |
| Webhook → Active | Off: AREA polls, it does not receive webhooks |
| Repository permissions | **Issues**: read and write · **Pull requests**: read and write · **Actions**: read · **Contents**: read · **Metadata**: read (always on) |
| Where can this GitHub App be installed? | **Any account**, or other users cannot install it on their repositories. It gives nobody access to yours |

The callback URL must match `PUBLIC_URL` exactly, scheme and port included. An app can hold several redirect URIs, but keep one app per deployment.

### 2. Get the credentials

1. The **Client ID** is at the top of the app's page.
2. Under **Client secrets**, click **Generate a new client secret** and copy it at once: GitHub shows it only once.

### 3. Configure AREA

In the root `.env`, next to the other OAuth settings:

```bash
# Keep the hosts already listed, the other services need them:
OAUTH_ALLOWED_HOSTS=github.com,accounts.google.com,oauth2.googleapis.com,discord.com
OAUTH_GITHUB_CLIENT_ID=<client id>
OAUTH_GITHUB_CLIENT_SECRET=<client secret>
OAUTH_GITHUB_INSTALL_URL=https://github.com/apps/<app slug>/installations/new
```

Set the client ID and secret, or neither: without them, GitHub shows as "Not available on this server yet". `core` reads them at startup, so restart it:

```bash
docker compose -f compose.yaml -f compose.dev.yaml up -d core
```

### 4. Connect an account and choose repositories

Every user does this once, with their own GitHub account:

1. In AREA, **Services → GitHub → Connect**, then authorize the app on GitHub.
2. GitHub then asks where to install the app: pick the account, **Only select repositories**, and check the ones workflows will use.

Both steps are needed: the first says who the user is, the second what AREA can reach. The Builder lists the repositories the app is installed on **and** the user has access to. So someone who skips the second step sees nothing of their own, only the repositories shared with them by a user who installed the app.

To add repositories later, use **Services → GitHub → Choose access**, or the link under the repository list in the Builder, then **Load the choices again**. For an organization's repositories, an owner of the organization may have to approve the installation.

### Changing permissions later

When you add a permission to the app (for example **Actions** to use "Workflow run failed"), GitHub asks every installation to accept it. Open [github.com/settings/installations](https://github.com/settings/installations), open the app's installation and accept the new permissions; until then, the nodes that need them fail with `github_rejected`.

## Troubleshooting

| Symptom | Cause | Fix |
| :-- | :-- | :-- |
| GitHub is missing from **Services** | The connector started before `core` created its catalog queue, and its manifest was lost | `docker compose -f compose.yaml -f compose.dev.yaml restart connector-github` |
| "Not available on this server yet" | `core` has no client ID or secret | Set both in `.env`, restart `core` |
| GitHub says the `redirect_uri` is not associated with the app | The callback URL does not match `PUBLIC_URL` | Add `<PUBLIC_URL>/api/connections/github/callback` as a Redirect URI |
| "GitHub did not complete the connection" | The authorization took too long, or an old `core` refuses the `iss` GitHub now sends back | Try again; check `docker logs area-core-1 \| grep -i github` |
| The repository list is empty, or misses the user's own repositories | The app is not installed on them | **Services → GitHub → Choose access**, or the link under the list (step 4) |
| **Choose access** does not show | `OAUTH_GITHUB_INSTALL_URL` is not set, or its host is not in `OAUTH_ALLOWED_HOSTS` | Set it, restart `core` |
| GitHub answers 404 on the install page | The app is private, or the slug is wrong | Make the app public (**Advanced**), check the slug |
| "The choices could not be loaded" | The connector cannot reach `api.github.com`, or the account is not connected | Check the connector's logs; it must be on the `default` network as well as `data` |
| A job fails with `github_rejected` | A permission is missing, the app is not installed on the repository, or the issue does not exist | Check the permissions (and accept them on the installation) and the installation |
| A job fails with `token_revoked` | The user revoked the app, or the grant expired (6 months unused) | Connect GitHub again from **Services** |

## Limits

- An event is seen within one polling interval (60 s), not at once. At most 50 events leave per poll; the rest come on the next polls.
- `labels` is a comma separated text: the manifest has no array type ([ADR-0020](/adr/0020-service-catalogue-and-about-json)), so `labels contains bug` also matches `debug`.
- A REAction runs at most once. If the connector dies during a call, the node fails as `interrupted` and its effect (a comment, a new issue) may or may not exist; it is never repeated.
- Long texts are cut at 10 000 characters in events; a comment or an issue body over 65 536 characters is refused.

To try the connector without the scheduler and the engine, see `dev:tick` and `dev:job` in the [connector's README](https://github.com/Matt4401/area/tree/main/apps/connector-github#try-it-without-core).
