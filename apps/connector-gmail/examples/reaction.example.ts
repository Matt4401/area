// Sketch of a REAction, for when epic #37 defines the REAction interface.
// Not imported and not declared in the manifest: delete this file, or move it
// to src/ once the interface exists.
//
// A REAction is a task the product performs in a service, with parameters that
// may reference earlier nodes, e.g. {{ trigger.title }}.
//
// export const sendMessage = {
//   id: 'send_message',
//   description: 'Post a message in a channel',
//   params: { channel: z.string(), content: z.string() },
//   publishes: ['message_id'],
//   run: async (params, credentials) => { /* call the service API */ },
// };
export {};
