import { ReactionError } from '@area/connector-kit';
import { describe, expect, test } from 'vitest';
import { manifest } from '../manifest.ts';
import { answer, fakeGitHub } from '../test-support.ts';
import { GitHubReactions } from './reactions.ts';

const job = (reaction: string, params: Record<string, unknown>) => ({
  runId: crypto.randomUUID(),
  attempt: 1,
  try: 1,
  nodeId: 'node_2',
  userId: crypto.randomUUID(),
  reaction,
  params: { repository: 'acme/app', issueNumber: 12, ...params } as never,
});
const rejection = async (promise: Promise<unknown>) =>
  promise.then(
    () => undefined,
    (e: unknown) => e as ReactionError,
  );

describe('GitHubReactions', () => {
  test('every REAction of the manifest has a handler, and nothing else does', () => {
    const { github } = fakeGitHub(() => answer(200));
    expect(Object.keys(new GitHubReactions(github).handlers).sort()).toEqual(
      manifest.reactions.map((r) => r.id).sort(),
    );
  });

  test('add_label posts the label and publishes every label of the issue', async () => {
    const { github, calls } = fakeGitHub(() => answer(200, [{ name: 'ui' }, { name: 'bug' }]));
    const out = await new GitHubReactions(github).addLabel(
      job('github.add_label', { label: 'bug' }),
    );
    expect(out).toEqual({ labels: 'ui,bug' });
    expect(calls[0]).toMatchObject({ method: 'POST', body: { labels: ['bug'] } });
    expect(calls[0]!.url.pathname).toBe('/repos/acme/app/issues/12/labels');
    expect(calls[0]!.headers.authorization).toBe('Bearer ghu_test');
  });

  test('an issue number is text, so the Builder can fill it from an earlier step', () => {
    for (const reaction of manifest.reactions) {
      const param = reaction.params.find((p) => p.key === 'issueNumber');
      expect(param?.type, reaction.id).toBe('string');
    }
  });

  test('a number that arrives as text is accepted', async () => {
    const { github, calls } = fakeGitHub(() => answer(200, []));
    await new GitHubReactions(github).addLabel(
      job('github.add_label', { label: 'bug', issueNumber: '7' }),
    );
    expect(calls[0]!.url.pathname).toBe('/repos/acme/app/issues/7/labels');
  });

  test('assign publishes who is assigned', async () => {
    const { github, calls } = fakeGitHub(() => answer(201, { assignees: [{ login: 'Lead' }] }));
    const out = await new GitHubReactions(github).assign(
      job('github.assign', { assignee: 'lead' }),
    );
    expect(out).toEqual({ assignees: 'Lead' });
    expect(calls[0]).toMatchObject({ body: { assignees: ['lead'] } });
  });

  test('assign fails for good when GitHub quietly drops the assignee', async () => {
    const { github } = fakeGitHub(() => answer(201, { assignees: [] }));
    const err = await rejection(
      new GitHubReactions(github).assign(job('github.assign', { assignee: 'ghost' })),
    );
    expect(err).toMatchObject({ code: 'assignee_not_assignable', retryable: false });
  });

  test('comment publishes the id and the link of the comment', async () => {
    const { github, calls } = fakeGitHub(() =>
      answer(201, { id: 99, html_url: 'https://github.com/acme/app/issues/12#issuecomment-99' }),
    );
    const out = await new GitHubReactions(github).comment(
      job('github.comment', { body: 'Thanks, looking into it.' }),
    );
    expect(out).toEqual({
      commentId: 99,
      commentUrl: 'https://github.com/acme/app/issues/12#issuecomment-99',
    });
    expect(calls[0]!.url.pathname).toBe('/repos/acme/app/issues/12/comments');
  });

  test('a transient GitHub error is retryable, a 404 is not', async () => {
    for (const [status, retryable] of [
      [503, true],
      [429, true],
      [404, false],
    ] as const) {
      const { github } = fakeGitHub(() => answer(status));
      const err = await rejection(
        new GitHubReactions(github).comment(job('github.comment', { body: 'hi' })),
      );
      expect(err).toMatchObject({ retryable });
    }
  });

  test.each([
    ['a path built from the repository', { repository: 'acme/../../admin' }],
    ['a repository with extra segments', { repository: 'acme/app/extra' }],
    ['a repository without an owner', { repository: 'app' }],
    ['a zero issue number', { issueNumber: 0 }],
    ['a fractional issue number', { issueNumber: 1.5 }],
    ['an issue number made of text', { issueNumber: '12/labels' }],
  ])('refuses %s before calling GitHub', async (_name, params) => {
    const { github, calls } = fakeGitHub(() => answer(200, []));
    const err = await rejection(
      new GitHubReactions(github).comment(job('github.comment', { body: 'hi', ...params })),
    );
    expect(err).toMatchObject({ code: 'invalid_parameter', retryable: false });
    expect(calls).toHaveLength(0);
  });

  test('a comment over 65536 characters fails at once and is not cut', async () => {
    const { github, calls } = fakeGitHub(() => answer(201, {}));
    const err = await rejection(
      new GitHubReactions(github).comment(job('github.comment', { body: 'x'.repeat(65_537) })),
    );
    expect(err).toMatchObject({ code: 'content_too_long', retryable: false });
    expect(calls).toHaveLength(0);
  });
});
