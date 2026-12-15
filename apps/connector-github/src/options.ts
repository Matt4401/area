import { Injectable } from '@nestjs/common';
import { type OptionsContext, OptionsFor, ReactionError } from '@area/connector-kit';
import { MAX_PARAM_OPTIONS, type ParamOption } from '@area/contracts';
import { GitHubApi } from './github/api.ts';
import { GitHubService } from './github/github.service.ts';

interface Installation {
  id: number;
}
interface Repositories {
  repositories: { full_name: string }[];
}

/**
 * The repositories a user can pick (#266). A GitHub App user token only sees what the app is
 * installed on, so this walks the user's installations rather than `GET /user/repos`.
 */
export async function listRepositories(token: string, api: GitHubApi): Promise<ParamOption[]> {
  const installations = await api.request<{ installations: Installation[] }>(
    token,
    'GET',
    '/user/installations',
    { query: { per_page: 100 } },
  );
  const options: ParamOption[] = [];
  for (const { id } of installations.data.installations) {
    for (let page = 1; options.length < MAX_PARAM_OPTIONS; page++) {
      const res = await api.request<Repositories>(
        token,
        'GET',
        `/user/installations/${id}/repositories`,
        { query: { per_page: 100, page } },
      );
      for (const repo of res.data.repositories) {
        options.push({ value: repo.full_name, label: repo.full_name });
      }
      if (res.data.repositories.length < 100) break;
    }
  }
  return options.slice(0, MAX_PARAM_OPTIONS);
}

@Injectable()
export class RepositoryOptions {
  constructor(private readonly github: GitHubService) {}

  private list({ token }: OptionsContext) {
    // The kit gives a token because the manifest has `auth`; a missing one is a wiring mistake.
    if (!token) throw new ReactionError('token_not_connected', 'GitHub is not connected', false);
    return listRepositories(token, this.github.api);
  }

  @OptionsFor('github.issue_opened', 'repository')
  issueOpened(context: OptionsContext) {
    return this.list(context);
  }

  @OptionsFor('github.add_label', 'repository')
  addLabel(context: OptionsContext) {
    return this.list(context);
  }

  @OptionsFor('github.assign', 'repository')
  assign(context: OptionsContext) {
    return this.list(context);
  }

  @OptionsFor('github.comment', 'repository')
  comment(context: OptionsContext) {
    return this.list(context);
  }

  @OptionsFor('github.pull_request_opened', 'repository')
  pullRequestOpened(context: OptionsContext) {
    return this.list(context);
  }

  @OptionsFor('github.workflow_run_failed', 'repository')
  workflowRunFailed(context: OptionsContext) {
    return this.list(context);
  }

  @OptionsFor('github.release_published', 'repository')
  releasePublished(context: OptionsContext) {
    return this.list(context);
  }

  @OptionsFor('github.create_issue', 'repository')
  createIssue(context: OptionsContext) {
    return this.list(context);
  }

  @OptionsFor('github.close_issue', 'repository')
  closeIssue(context: OptionsContext) {
    return this.list(context);
  }

  @OptionsFor('github.request_review', 'repository')
  requestReview(context: OptionsContext) {
    return this.list(context);
  }
}
