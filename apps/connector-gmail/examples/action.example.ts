// Sketch of an Action, for when epic #36 defines the Action interface.
// Not imported and not declared in the manifest: delete this file, or move it
// to src/ once the interface exists.
//
// An Action is an event the product detects; a hook detects it and publishes
// the keys the next nodes may reference, e.g. {{ trigger.title }}.
//
// export const issueOpened = {
//   id: 'issue_opened',
//   description: 'A new issue is opened in a repository',
//   params: { repository: z.string() },
//   publishes: ['title', 'url', 'author'],
//   detect: async (params, credentials, since) => { /* poll or webhook */ },
// };
export {};
