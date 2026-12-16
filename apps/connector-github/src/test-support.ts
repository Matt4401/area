import { GitHubApi } from './github/api.ts';
import type { GitHubService } from './github/github.service.ts';

/** A JSON answer as GitHub would send it. */
export const answer = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  new Response(status === 204 || status === 304 ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

export interface Call {
  method: string;
  url: URL;
  body: unknown;
  headers: Record<string, string>;
}

/**
 * A GitHub service whose API answers from `respond`, recording every call. The token is a
 * fixed fake: `credentials` is not involved.
 */
export function fakeGitHub(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const call: Call = {
      method: init?.method ?? 'GET',
      url: new URL(String(input)),
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
      headers: (init?.headers ?? {}) as Record<string, string>,
    };
    calls.push(call);
    return respond(call);
  };
  const api = new GitHubApi('https://api.github.com', fetcher, 1000);
  const github = {
    api,
    withToken: <T>(_userId: string, call: (token: string, api: GitHubApi) => Promise<T>) =>
      call('ghu_test', api),
  } as unknown as GitHubService;
  return { github, api, calls };
}
