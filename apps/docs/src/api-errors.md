# API errors

Every error the API returns has the same body, served as `application/problem+json`. It follows [RFC 9457 Problem Details](https://www.rfc-editor.org/rfc/rfc9457), plus a stable `code` and, for invalid requests, an `errors` list.

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "code": "validation_failed",
  "detail": "The request does not match the documented schema",
  "errors": [{ "path": "client", "message": "Invalid option: expected one of \"web\"|\"mobile\"" }]
}
```

| Field    | Always | Meaning                                                                                  |
| :------- | :----: | :--------------------------------------------------------------------------------------- |
| `type`   |   ✅   | Always `about:blank`: the meaning is in `status` and `code`                              |
| `title`  |   ✅   | HTTP status phrase                                                                       |
| `status` |   ✅   | Same as the HTTP status code                                                             |
| `code`   |   ✅   | Stable, `snake_case`. **Clients branch on this**                                         |
| `detail` |        | English explanation for developers. It may change: never parse it, never show it as is  |
| `errors` |        | Only with `validation_failed`: one entry per problem, `path` is the dotted field path (empty for the whole body) |
| `workflowErrors` |  | Only with `workflow_invalid`: one entry per problem (`code`, `nodeId`, and `param` or `reference` when there is one); the same list as the `errors` of a save |

The schema lives in [`@area/contracts`](https://github.com/Matt4401/area/blob/main/packages/contracts/src/api/error.ts) (`problemDetails`) and appears in `/api/openapi.json` as `ProblemDetailsDto`. Each endpoint's documented error responses reference it and list the codes it can return.

## Codes

| Code                    | Status | When                                                                     |
| :---------------------- | :----: | :----------------------------------------------------------------------- |
| `validation_failed`     |  400   | Body, query or params do not match the endpoint's schema                 |
| `bad_request`           |  400   | The body is not valid JSON                                               |
| `invalid_cursor` | 400 | Run list: the `cursor` was not returned by this API. Start again from the first page |
| `dependency_missing` | 400 | Parameter options: a parameter it `dependsOn` has no value yet |
| `confirmation_expired` | 400 | Confirm: the link is older than 24 h. Offer a resend |
| `confirmation_invalid` | 400 | Confirm: the token is malformed, tampered with or for an account that no longer exists |
| `unauthorized`          |  401   | No valid session on a route that needs one                               |
| `invalid_credentials`   |  401   | Login: wrong identifier or password, whichever it was                    |
| `email_not_confirmed`   |  403   | Login: the account exists but its email is not confirmed yet             |
| `foreign_origin`        |  403   | An unsafe request (`POST`, `PUT`, `PATCH`, `DELETE`) from another site   |
| `not_found`             |  404   | Unknown route or resource, including another user's workflow or run      |
| `unknown_service` | 404 | Connections: no OAuth2 service by that name in the catalogue |
| `not_connected` | 409 | Parameter options: the user has not connected the service. Offer Connect |
| `connection_revoked` | 409 | Parameter options: the service refused access. Offer Reconnect |
| `username_taken` | 409 | Register: another account has this username, whatever its case |
| `not_connectable` | 409 | Connections: the server has no OAuth2 client for this service. Hide Connect (`connectable: false`) |
| `workflow_stale` | 409 | Save: the `version` sent is behind the stored one; reload the workflow |
| `workflow_limit` | 409 | Create: the user already has the most live workflows allowed (100) |
| `run_running` | 409 | Re-run: the run's current attempt is still running; wait until it ends |
| `run_nothing_failed` | 409 | Re-run failed: the run succeeded, so no node failed. Offer re-run all |
| `run_payload_unavailable` | 409 | Re-run: the trigger payload or an output it needs was purged or truncated; `detail` names it. The run cannot be replayed |
| `workflow_invalid` | 422 | Save or enable: the workflow does not validate; `workflowErrors` lists why |
| `rerun_option_not_allowed` | 422 | Re-run: `useCurrentVersion` was sent with `mode: failed`, which resumes the original version |
| `workflow_not_runnable` | 422 | Re-run with `useCurrentVersion`: the workflow was deleted or its current version is a draft |
| `too_many_requests`     |  429   | Rate limit reached: wait and retry                                       |
| `internal_server_error` |  500   | A bug on our side. The body says nothing more; the server logs the error |
| `service_unavailable`   |  503   | A feature that needs configuration the server lacks (e.g. Google sign-in) |

An error thrown without a code gets the status phrase in `snake_case` (`409` → `conflict`). Endpoints document the specific codes they return in the API reference (`/api/docs`).

## In the server

- A global exception filter in `core` ([`problem-details.filter.ts`](https://github.com/Matt4401/area/blob/main/apps/core/src/modules/gateway/http/problem-details.filter.ts)) turns whatever a request throws into this shape. That includes Fastify's own errors and errors thrown by middleware.
- `ZodValidationPipe` is global: a controller only types its `@Body()` with a Zod DTO ([ADR-0017](./adr/0017-openapi-generation-from-zod-contracts.md)).
- Throw Nest exceptions with a code when the client can act on it:

  ```ts
  throw new ForbiddenException({ code: 'email_not_confirmed', message: 'Confirm your email first' });
  ```

- Document the errors a route raises itself with `@ApiProblems()`, one entry per status with the codes it can carry. `validation_failed` (any route with a body) and `foreign_origin` (any unsafe method) come from global machinery: [`global-problems.ts`](https://github.com/Matt4401/area/blob/main/apps/core/src/modules/gateway/http/global-problems.ts) adds them to the spec, so routes never list them. The OpenAPI test fails if a documented error response does not use the shared schema, or if an operation lacks a global problem it can reach.
- A `500` never carries its message: it may come from a library and contain internals. Only the server log has it.
