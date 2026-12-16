# about.json and connector manifests

How a connector describes what it offers, and how `core` exposes the whole catalogue to the clients. Why it works this way: [ADR-0020](../adr/0020-service-catalogue-and-about-json.md). The Zod schemas in [`packages/contracts/src/catalog`](https://github.com/Matt4401/area/tree/main/packages/contracts/src/catalog) are the source of truth; this page explains them.

```mermaid
flowchart LR
  C[connector] -- "manifest.v1 at startup<br/>connector.heartbeat.v1 every 30 s" --> Q[(core.catalog)]
  Q --> CAT[catalog module]
  CAT --- DB[(catalog database)]
  CAT -- "GET /api/about.json" --> W[web]
  CAT -- "GET /api/about.json" --> A[Android]
```

## Manifest

Published by `connector-kit` to `core.catalog` at every startup, from the connector's `src/manifest.ts`. It is validated when the connector boots and again when `core` receives it.

| Field | Type | Required | Meaning |
| :-- | :-- | :-: | :-- |
| `schemaVersion` | `1` | yes | Version of this shape. |
| `name` | kebab-case string | yes | Service id, e.g. `github`. Its broker user is `connector-<name>`. |
| `version` | semver string | yes | Version of the connector, e.g. `1.4.0`. |
| `displayName` | [text](#texts) | yes | Name shown to users, e.g. "GitHub". |
| `description` | [text](#texts) | yes | One sentence on what the Service offers. |
| `color` | `#rrggbb` | yes | Brand colour. |
| `icon` | SVG string, 16 KB at most | no | Logo. Sanitized by `core`, which serves it; see [Icons](#icons). |
| `auth` | `{ type: 'none' }`, or `{ type: 'oauth2', scopes, authorizationUrl, tokenUrl, revocationUrl?, authorizationParams? }` | yes | Whether the user must connect an account first. For OAuth2: the scopes asked (GitHub Apps ignore them) and the provider's `https` endpoints; `revocationUrl` (RFC 7009) is called on disconnect. `authorizationParams` adds `access_type`, `prompt` or `permissions` to the authorization URL (Google: `{ access_type: 'offline', prompt: 'consent' }` for a refresh token; Discord: the `permissions` of the bot). `core` calls them only if their host is in its `OAUTH_ALLOWED_HOSTS`, with the client from `OAUTH_<SERVICE>_CLIENT_ID` and `_SECRET` ([ADR-0023](../adr/0023-delegated-credentials.md)). |
| `actions` | [node](#nodes)[] | yes | Events the connector detects. |
| `reactions` | [node](#nodes)[] | yes | Tasks the connector performs. |

### Nodes

| Field | Type | Required | Meaning |
| :-- | :-- | :-: | :-- |
| `id` | `<service>.<name>`, `name` in snake_case | yes | Identifier used in workflows and messages, e.g. `github.issue_opened`. Must start with the manifest's `name`. Unique in the manifest. |
| `label` | [text](#texts) | yes | Short name shown in lists. |
| `description` | [text](#texts) | yes | What the node does or detects. |
| `deprecated` | boolean | no | `true` announces that the node will be removed. Clients stop offering it for new workflows. |
| `params` | [parameter](#parameters)[] | yes | What the user fills in. May be empty. |
| `outputs` | [output](#outputs)[] | yes | Keys the node may publish to later nodes. May be empty, never missing. |
| `pollIntervalSeconds` | integer, 30 to 86400 | no | Actions only. How often the scheduler polls a trigger of this Action. Default 60. No workflow overrides it ([ADR-0025](../adr/0025-hooks-polling-and-event-identification.md)). |

### Parameters

Every parameter has these fields, plus those of its `type`:

| Field | Type | Required | Meaning |
| :-- | :-- | :-: | :-- |
| `key` | camelCase or snake_case string | yes | Name of the value in the workflow, unique in the node. |
| `type` | see below | yes | Which widget the clients show and how the value is checked. |
| `label` | [text](#texts) | yes | Field label. |
| `description` | [text](#texts) | no | Help text under the field. |
| `required` | boolean | no | Default `true`. |

| `type` | Extra fields | Value in a workflow | Widget |
| :-- | :-- | :-- | :-- |
| `string` | `minLength`, `maxLength`, `pattern`, `placeholder`, `default` | string | One-line input |
| `text` | `maxLength`, `placeholder`, `default` | string | Multi-line input |
| `number` | `min`, `max`, `integer`, `default` | number | Number input |
| `boolean` | `default` | boolean | Switch |
| `select` | `multiple`, and either `options: { value, label }[]` or `source: 'dynamic'` with `dependsOn` | string, or string[] when `multiple` | List; for `dynamic`, filled from the user's account |
| `datetime` | `default` | ISO 8601 date-time | Date and time picker |
| `duration` | `min`, `max` (seconds), `default` | integer number of seconds | Duration picker |

A dynamic `select` gets its options from the connector when the form opens, with the user's own account (issue #170). `dependsOn` lists the keys of other parameters of the same node whose values the connector needs, for example the Discord server before its channels; the client asks again when one of them changes.

Clients ask `POST /api/catalog/nodes/{ref}/params/{key}/options` with `{ "values": { "<dependsOn key>": "<value>" } }` and get `{ "options": [{ "value", "label" }] }`, at most 1000. `core` forwards only the `dependsOn` values to the connector (`options.request.v1` on `connector.<name>`, direct reply-to) and never caches the answer (`Cache-Control: no-store`). Errors: `dependency_missing` (400), `not_connected` or `connection_revoked` (409: offer Connect or Reconnect), `service_unavailable` (503: connector down, failing or silent for 5 s), `too_many_requests` (429: more than 30 lists a minute for the user, or 120 for the client IP, since each call reaches the service with the user's token).

In the connector, each dynamic parameter has exactly one provider, a method marked `@OptionsFor('<node id>', '<param key>')` in any of its providers; it receives `{ userId, token, values }` and returns the options. The connector refuses to start if one is missing or names no dynamic parameter.

### Outputs

| Field | Type | Required | Meaning |
| :-- | :-- | :-: | :-- |
| `key` | camelCase or snake_case string | yes | Name later nodes reference, e.g. `{{ trigger.title }}`. Unique in the node. |
| `type` | `string`, `number`, `boolean` or `datetime` | yes | Lets the save-time validation check the operators of a condition. |
| `label` | [text](#texts) | yes | Shown when the user picks a key to insert. |

### Texts

Every user-facing text is an object with one string per language: `en` is required, `fr` is optional. Clients show the user's language and fall back to `en`. Texts are plain text, never HTML or Markdown.

```json
{ "en": "Issue opened", "fr": "Issue ouverte" }
```

## about.json

`GET /api/about.json`, public, described in the OpenAPI document that `core` serves at `/api/openapi.json`.

| Field | Type | Meaning |
| :-- | :-- | :-- |
| `schemaVersion` | `1` | Version of this shape. |
| `generatedAt` | ISO 8601 date-time | When `core` built the document. |
| `services` | service[] | Every connector `core` has received a manifest from, sorted by `name`. |

A service in `about.json` is its manifest, with these differences:

| Field | Meaning |
| :-- | :-- |
| `iconUrl` | URL of the sanitized icon, or `null` when the manifest has none. Replaces `icon`. |
| `available` | `false` when the connector has not been heard from for three heartbeat intervals. |
| `lastSeenAt` | Time of the last manifest or heartbeat received. |
| `auth` | For OAuth2, `{ type: 'oauth2', scopes }` only: the endpoints stay in `core`. |

### Example

```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-12-13T10:00:00.000Z",
  "services": [
    {
      "schemaVersion": 1,
      "name": "github",
      "version": "1.0.0",
      "displayName": { "en": "GitHub" },
      "description": { "en": "Issues and pull requests", "fr": "Issues et pull requests" },
      "color": "#24292f",
      "iconUrl": "/api/catalog/icons/github.3f9a1c2b7d4e.svg",
      "auth": { "type": "oauth2", "scopes": ["repo"] },
      "available": true,
      "lastSeenAt": "2026-12-13T09:59:41.000Z",
      "actions": [
        {
          "id": "github.issue_opened",
          "label": { "en": "Issue opened", "fr": "Issue ouverte" },
          "description": { "en": "A new issue is opened in a repository" },
          "params": [
            {
              "key": "repo",
              "type": "select",
              "source": "dynamic",
              "label": { "en": "Repository", "fr": "Dépôt" }
            },
            {
              "key": "labels",
              "type": "string",
              "required": false,
              "label": { "en": "Only with label" }
            }
          ],
          "outputs": [
            { "key": "title", "type": "string", "label": { "en": "Title", "fr": "Titre" } },
            { "key": "number", "type": "number", "label": { "en": "Number", "fr": "Numéro" } },
            { "key": "url", "type": "string", "label": { "en": "Link", "fr": "Lien" } }
          ]
        }
      ],
      "reactions": []
    }
  ]
}
```

## When a connector is down

`core` keeps the last manifest it received. When no heartbeat or manifest has arrived for three intervals (90 seconds by default), the service stays in `about.json` with `available: false`:

- clients keep showing it, greyed out, so existing workflows can still be opened and edited;
- jobs for it wait in its queue `connector.<name>` and run when it is back ([ADR-0008](../adr/0008-message-broker.md));
- it becomes `available: true` again at its next heartbeat.

A manifest replaces the previous one of that service. A node missing from the new manifest disappears from `about.json`, and the workflows using it become invalid. To remove a node, publish it with `deprecated: true` first.

## Icons

`core` sanitizes the SVG of a manifest when it receives it: only an allow-list of drawing elements and attributes is kept; scripts, event handlers, `foreignObject` and external references are removed. A larger icon than 16 KB is refused with the manifest. The result is served at `/api/catalog/icons/<service>.<hash>.svg` with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`, `X-Content-Type-Options: nosniff`, so even a missed element cannot run, and an immutable cache, since the hash changes with the content.

## Versioning

`about.json` and the manifest each carry `schemaVersion`.

- **Compatible change**, same version: a new optional field, a new optional text language. Clients ignore what they do not know.
- **Breaking change**, next version: a field removed, renamed or made required, a changed meaning. For `about.json`, `core` keeps serving the previous version (`/api/about.json?v=1`) until web and Android have moved. For the manifest, `core` accepts both versions during the migration, like every message.
- **A new parameter or output type** is a change in `contracts` that the clients must render: release them first, then let connectors use it.
