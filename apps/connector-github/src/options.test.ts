import { MAX_PARAM_OPTIONS } from '@area/contracts';
import { describe, expect, test } from 'vitest';
import { listRepositories } from './options.ts';
import { answer, fakeGitHub } from './test-support.ts';

const repos = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({ full_name: `acme/repo-${from + i}` }));

describe('listRepositories', () => {
  test('lists the repositories of every installation the user can reach', async () => {
    const { api, calls } = fakeGitHub(({ url }) =>
      url.pathname === '/user/installations'
        ? answer(200, { installations: [{ id: 1 }, { id: 2 }] })
        : answer(200, { repositories: url.pathname.includes('/1/') ? repos(1, 2) : repos(10, 1) }),
    );
    expect(await listRepositories('ghu_test', api)).toEqual([
      { value: 'acme/repo-1', label: 'acme/repo-1' },
      { value: 'acme/repo-2', label: 'acme/repo-2' },
      { value: 'acme/repo-10', label: 'acme/repo-10' },
    ]);
    expect(calls.map((c) => c.url.pathname)).toEqual([
      '/user/installations',
      '/user/installations/1/repositories',
      '/user/installations/2/repositories',
    ]);
  });

  test('follows the pages of one installation and stops at the cap', async () => {
    const { api } = fakeGitHub(({ url }) =>
      url.pathname === '/user/installations'
        ? answer(200, { installations: [{ id: 1 }] })
        : answer(200, {
            repositories: repos((Number(url.searchParams.get('page')) - 1) * 100, 100),
          }),
    );
    expect(await listRepositories('ghu_test', api)).toHaveLength(MAX_PARAM_OPTIONS);
  });

  test('a user with no installation gets an empty list, not an error', async () => {
    const { api } = fakeGitHub(() => answer(200, { installations: [] }));
    expect(await listRepositories('ghu_test', api)).toEqual([]);
  });
});
