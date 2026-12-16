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
      for (const param of reaction.params.filter((p) => /Number$/.test(p.key))) {
        expect(param.type, `${reaction.id}#${param.key}`).toBe('string');
      }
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

  test('create_issue opens an issue with its labels and publishes its number', async () => {
    const { github, calls } = fakeGitHub(() =>
      answer(201, { number: 42, html_url: 'https://github.com/acme/app/issues/42' }),
    );
    const out = await new GitHubReactions(github).createIssue(
      job('github.create_issue', {
        title: 'Mail from a client',
        body: 'It crashes',
        labels: 'bug, support',
      }),
    );
    expect(out).toEqual({ number: 42, url: 'https://github.com/acme/app/issues/42' });
    expect(calls[0]!.url.pathname).toBe('/repos/acme/app/issues');
    expect(calls[0]!.body).toEqual({
      title: 'Mail from a client',
      body: 'It crashes',
      labels: ['bug', 'support'],
    });
  });

  test('create_issue leaves out an empty body and no labels', async () => {
    const { github, calls } = fakeGitHub(() => answer(201, { number: 1, html_url: 'u' }));
    await new GitHubReactions(github).createIssue(
      job('github.create_issue', { title: 'Short', body: '  ', labels: '' }),
    );
    expect(calls[0]!.body).toEqual({ title: 'Short' });
  });

  test('create_issue refuses too many or too long labels before calling GitHub', async () => {
    const { github, calls } = fakeGitHub(() => answer(201, {}));
    const many = Array.from({ length: 11 }, (_, i) => `l${i}`).join(',');
    for (const labels of [many, 'x'.repeat(51)]) {
      const err = await rejection(
        new GitHubReactions(github).createIssue(job('github.create_issue', { title: 't', labels })),
      );
      expect(err).toMatchObject({ code: 'invalid_parameter', retryable: false });
    }
    expect(calls).toHaveLength(0);
  });

  test('close_issue comments first, then closes with its reason', async () => {
    const { github, calls } = fakeGitHub(({ method }) =>
      method === 'PATCH'
        ? answer(200, { state: 'closed', html_url: 'https://github.com/acme/app/issues/12' })
        : answer(201, { id: 1 }),
    );
    const out = await new GitHubReactions(github).closeIssue(
      job('github.close_issue', { comment: 'Fixed in 1.2', reason: 'not_planned' }),
    );
    expect(out).toEqual({ state: 'closed', url: 'https://github.com/acme/app/issues/12' });
    expect(calls.map((c) => [c.method, c.url.pathname])).toEqual([
      ['POST', '/repos/acme/app/issues/12/comments'],
      ['PATCH', '/repos/acme/app/issues/12'],
    ]);
    expect(calls[1]!.body).toEqual({ state: 'closed', state_reason: 'not_planned' });
  });

  test('close_issue without a comment only closes, as completed', async () => {
    const { github, calls } = fakeGitHub(() => answer(200, { state: 'closed', html_url: 'u' }));
    await new GitHubReactions(github).closeIssue(job('github.close_issue', {}));
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toEqual({ state: 'closed', state_reason: 'completed' });
  });

  test('request_review asks the reviewer on the pull request', async () => {
    const { github, calls } = fakeGitHub(() =>
      answer(201, {
        requested_reviewers: [{ login: 'Lead' }],
        html_url: 'https://github.com/acme/app/pull/7',
      }),
    );
    const out = await new GitHubReactions(github).requestReview(
      job('github.request_review', { pullNumber: '7', reviewer: 'lead' }),
    );
    expect(out).toEqual({ reviewers: 'Lead', url: 'https://github.com/acme/app/pull/7' });
    expect(calls[0]!.url.pathname).toBe('/repos/acme/app/pulls/7/requested_reviewers');
    expect(calls[0]!.body).toEqual({ reviewers: ['lead'] });
  });

  test('request_review fails for good when the reviewer is not requested', async () => {
    const { github } = fakeGitHub(() => answer(201, { requested_reviewers: [], html_url: 'u' }));
    const err = await rejection(
      new GitHubReactions(github).requestReview(
        job('github.request_review', { pullNumber: 7, reviewer: 'ghost' }),
      ),
    );
    expect(err).toMatchObject({ code: 'reviewer_not_requestable', retryable: false });
  });
});
