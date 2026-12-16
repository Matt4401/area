// Sketch of a REAction, run through `connector-kit` (ADR-0024). Not imported: copy it into src/,
// add the class to the providers of src/nodes.module.ts, and declare the REAction in the
// manifest, or the connector refuses to start.
//
// A REAction is a task the product performs in a service. Its parameters are already resolved:
// {{ trigger.title }} is a value here. It returns the keys later nodes can reference, or throws:
// a `ReactionError` with its code, or an HTTP error with a `status`, which the kit classifies.
// The kit runs a redelivered job once and reports the result; the engine decides on retries.
//
// import { Injectable } from '@nestjs/common';
// import { ReactionError, type ReactionFunction, ReactionHandler, TokenClient } from '@area/connector-kit';
//
// @Injectable()
// export class Reactions {
//   constructor(private readonly tokens: TokenClient) {}
//
//   @ReactionHandler('template.send_message')
//   readonly sendMessage: ReactionFunction = async ({ userId, params }) => {
//     if (!params.content) throw new ReactionError('invalid_parameter', 'content is required');
//     const token = await this.tokens.forUser(userId); // use it, never store it
//     const res = await fetch('https://api.example.com/messages', {
//       method: 'POST',
//       headers: { authorization: `Bearer ${token}` },
//       body: JSON.stringify({ content: params.content }),
//     });
//     if (!res.ok) throw Object.assign(new Error(), { status: res.status });
//     return { messageId: ((await res.json()) as { id: string }).id };
//   };
// }
export {};
