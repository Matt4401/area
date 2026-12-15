import { expect, test } from 'vitest';
import { manifest } from '../manifest.ts';
import { answer, fakeGitHub } from '../test-support.ts';
import { GitHubActions } from './actions.ts';

test('every Action of the manifest has a poll function, and nothing else does', () => {
  const { api } = fakeGitHub(() => answer(200, []));
  expect(Object.keys(new GitHubActions(api).handlers).sort()).toEqual(
    manifest.actions.map((a) => a.id).sort(),
  );
});

test('a poll without a token or with a bad repository fails before calling GitHub', async () => {
  const { api, calls } = fakeGitHub(() => answer(200, []));
  const poll = new GitHubActions(api).handlers['github.release_published']!;
  const base = { triggerId: 't', userId: 'u', enabledAt: new Date(), cursor: null, maxEvents: 50 };
  await expect(
    poll({ ...base, params: { repository: 'acme/app' }, accessToken: undefined }),
  ).rejects.toMatchObject({ code: 'token_missing' });
  await expect(
    poll({ ...base, params: { repository: 'acme/../x' }, accessToken: 'ghu_test' }),
  ).rejects.toMatchObject({ code: 'invalid_parameter' });
  expect(calls).toHaveLength(0);
});
