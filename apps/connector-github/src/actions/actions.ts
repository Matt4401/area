import { Injectable } from '@nestjs/common';
import { ActionHandler, type PollFunction } from '@area/connector-kit';
import { GitHubApi } from '../github/api.ts';
import { cut, pollNumbered, pollTimed, repoPath, target } from './polling.ts';

const labelNames = (labels: (string | { name?: string })[] = []) =>
  labels
    .map((label) => (typeof label === 'string' ? label : (label.name ?? '')))
    .filter(Boolean)
    .join(','); // the manifest has no array type (ADR-0020)

interface Issue {
  id: number;
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  created_at: string;
  user: { login: string } | null;
  labels: (string | { name?: string })[];
  /** Pull requests come back from the issues endpoint too; only they carry this field. */
  pull_request?: unknown;
}

interface PullRequest {
  id: number;
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  created_at: string;
  draft?: boolean;
  user: { login: string } | null;
  head: { ref: string };
  base: { ref: string };
}

interface WorkflowRun {
  id: number;
  run_attempt?: number;
  run_number: number;
  name: string | null;
  head_branch: string | null;
  head_sha: string;
  html_url: string;
  updated_at: string;
  actor: { login: string } | null;
}

interface Release {
  id: number;
  tag_name: string;
  name: string | null;
  body: string | null;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
  author: { login: string } | null;
}

// Each poll function is `async`, so a bad parameter is a rejection like any other failure.

/** `github.issue_opened` (#267): a new issue, pull requests excluded. */
export const issueOpened =
  (api: GitHubApi): PollFunction =>
  async (context) => {
    const input = { ...context, api };
    const { token, owner, repo, full } = target(input);
    return await pollNumbered<Issue>(input, {
      path: `${repoPath(owner, repo)}/issues`,
      scope: full,
      token,
      keep: (issue) => !issue.pull_request,
      event: (issue) => ({
        key: `issue:${issue.id}`,
        data: {
          title: issue.title,
          body: cut(issue.body),
          url: issue.html_url,
          number: issue.number,
          author: issue.user?.login ?? '',
          labels: labelNames(issue.labels),
          createdAt: issue.created_at,
        },
      }),
    });
  };

/** `github.pull_request_opened`: a new pull request, drafts included (`draft` says which). */
export const pullRequestOpened =
  (api: GitHubApi): PollFunction =>
  async (context) => {
    const input = { ...context, api };
    const { token, owner, repo, full } = target(input);
    return await pollNumbered<PullRequest>(input, {
      path: `${repoPath(owner, repo)}/pulls`,
      scope: full,
      token,
      keep: () => true,
      event: (pr) => ({
        key: `pull_request:${pr.id}`,
        data: {
          title: pr.title,
          body: cut(pr.body),
          url: pr.html_url,
          number: pr.number,
          author: pr.user?.login ?? '',
          branch: pr.head.ref,
          baseBranch: pr.base.ref,
          draft: pr.draft ?? false,
          createdAt: pr.created_at,
        },
      }),
    });
  };

/**
 * `github.workflow_run_failed`: a GitHub Actions run ends in failure, optionally on one branch.
 * The key holds the attempt, so a re-run that fails again is a new event.
 */
export const workflowRunFailed =
  (api: GitHubApi): PollFunction =>
  async (context) => {
    const input = { ...context, api };
    const { token, owner, repo, full } = target(input);
    const branch = typeof context.params.branch === 'string' ? context.params.branch.trim() : '';
    return await pollTimed<WorkflowRun>(input, {
      path: `${repoPath(owner, repo)}/actions/runs`,
      query: { status: 'failure', ...(branch ? { branch } : {}) },
      scope: `${full}#${branch}`,
      token,
      list: (data) => (data as { workflow_runs?: WorkflowRun[] }).workflow_runs ?? [],
      timeOf: (run) => run.updated_at,
      event: (run) => ({
        key: `run:${run.id}:${run.run_attempt ?? 1}`,
        data: {
          workflow: run.name ?? '',
          branch: run.head_branch ?? '',
          commit: run.head_sha,
          author: run.actor?.login ?? '',
          url: run.html_url,
          runNumber: run.run_number,
          failedAt: run.updated_at,
        },
      }),
    });
  };

/** `github.release_published`: a release is published; drafts are not (they have no date). */
export const releasePublished =
  (api: GitHubApi): PollFunction =>
  async (context) => {
    const input = { ...context, api };
    const { token, owner, repo, full } = target(input);
    return await pollTimed<Release>(input, {
      path: `${repoPath(owner, repo)}/releases`,
      scope: full,
      token,
      list: (data) => (Array.isArray(data) ? (data as Release[]) : []),
      timeOf: (release) => (release.draft ? null : release.published_at),
      event: (release) => ({
        key: `release:${release.id}`,
        data: {
          tag: release.tag_name,
          name: release.name || release.tag_name,
          notes: cut(release.body),
          url: release.html_url,
          prerelease: release.prerelease,
          author: release.author?.login ?? '',
          publishedAt: release.published_at ?? '',
        },
      }),
    });
  };

/** The Actions of this connector, for the kit to poll. */
@Injectable()
export class GitHubActions {
  @ActionHandler('github.issue_opened')
  readonly issueOpened: PollFunction;

  @ActionHandler('github.pull_request_opened')
  readonly pullRequestOpened: PollFunction;

  @ActionHandler('github.workflow_run_failed')
  readonly workflowRunFailed: PollFunction;

  @ActionHandler('github.release_published')
  readonly releasePublished: PollFunction;

  constructor(api: GitHubApi) {
    this.issueOpened = issueOpened(api);
    this.pullRequestOpened = pullRequestOpened(api);
    this.workflowRunFailed = workflowRunFailed(api);
    this.releasePublished = releasePublished(api);
  }
}
