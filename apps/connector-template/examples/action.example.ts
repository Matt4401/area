// Sketch of an Action, polled through `connector-kit` (ADR-0025). Not imported: copy it into
// src/, add the class to the providers of src/nodes.module.ts, and declare the Action in the
// manifest (optionally with `pollIntervalSeconds`, 30 s at least, 60 s by default): the connector
// refuses to start when the two do not match.
//
// An Action is an event the product detects. Its poll function gets the trigger's parameters,
// the user's access token, `enabledAt` and the cursor it returned last time (null at first), and
// returns the new events, oldest first and at most `maxEvents`, with the next cursor. The kit
// locks the trigger, drops keys it already emitted, sends each new event to the engine once and
// stores the cursor. Each event's `data` are the keys later nodes reference, e.g.
// {{ trigger.title }}.
//
// import { Injectable } from '@nestjs/common';
// import { ActionHandler, PollError, type PollFunction } from '@area/connector-kit';
//
// @Injectable()
// export class Actions {
//   @ActionHandler('template.issue_opened')
//   readonly issueOpened: PollFunction = async ({ params, accessToken, cursor, enabledAt, maxEvents }) => {
//     // The cursor is yours: here, the highest issue id seen so far.
//     const after = typeof cursor === 'number' ? cursor : 0;
//     const res = await fetch(`https://api.github.com/repos/${params.repo}/issues?sort=created&direction=asc&per_page=100`, {
//       headers: { authorization: `Bearer ${accessToken}` },
//     });
//     if (res.status === 429 || res.status === 403) {
//       const seconds = Number(res.headers.get('retry-after') ?? 60);
//       throw new PollError('rate_limited', 'GitHub is rate limiting', { status: res.status, retryAfterMs: seconds * 1000 });
//     }
//     if (!res.ok) throw new PollError(`http_${res.status}`, 'GitHub refused the poll', { status: res.status });
//     const issues = (await res.json()) as { id: number; title: string; created_at: string }[];
//     const fresh = issues.filter((i) => i.id > after && new Date(i.created_at) >= enabledAt).slice(0, maxEvents);
//     return {
//       // The immutable id, not the issue number: it identifies this occurrence for good.
//       events: fresh.map((i) => ({ key: `issue:${i.id}`, data: { title: i.title } })),
//       cursor: fresh.at(-1)?.id ?? after,
//     };
//   };
// }
export {};
