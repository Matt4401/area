import { Injectable } from '@nestjs/common';
import { ReactionError } from '@area/connector-kit';
import type { KeyValues, Message } from '@area/contracts';
import { GitHubService } from '../github/github.service.ts';
import { numberOf, repositoryOf, textOf } from '../github/params.ts';

type Job = Message<'reaction.job.v1'>['payload'];
export type Reaction = (job: Job) => Promise<KeyValues>;

const repoPath = (params: KeyValues) => {
  const { owner, repo } = repositoryOf(params);
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
};
const issuePath = (params: KeyValues) =>
  `${repoPath(params)}/issues/${numberOf(params, 'issueNumber')}`;

/** An optional text: absent, empty or blank is none. */
const optionalText = (params: KeyValues, key: string, max: number) => {
  const value = params[key];
  return typeof value === 'string' && value.trim() !== '' ? textOf(params, key, max) : undefined;
};

/** `bug, ui` as GitHub labels: at most 10, each at most 50 characters. */
const labelsOf = (params: KeyValues) => {
  const labels = (optionalText(params, 'labels', 600) ?? '')
    .split(',')
    .map((label) => label.trim())
    .filter(Boolean);
  if (labels.length > 10 || labels.some((label) => label.length > 50)) {
    throw new ReactionError(
      'invalid_parameter',
      'labels: at most 10, of 50 characters each',
      false,
    );
  }
  return labels;
};

/**
 * The GitHub REActions (#268). Each one acts with the user's own token, asked from `credentials`
 * at that moment. The kit's `handleReactionJob` makes a redelivered job run once; the one gap is
 * `comment`, which GitHub does not deduplicate (see the README).
 */
@Injectable()
export class GitHubReactions {
  constructor(private readonly github: GitHubService) {}

  /** A throw before the call (bad parameter) must be a rejection: `handleReactionJob` only catches those. */
  /** `github.add_label`. */
  readonly addLabel: Reaction = async (job) => {
    const path = issuePath(job.params);
    const label = textOf(job.params, 'label', 50);
    return await this.github.withToken(job.userId, async (token, api) => {
      const res = await api.request<{ name: string }[]>(token, 'POST', `${path}/labels`, {
        body: { labels: [label] },
      });
      return { labels: res.data.map((l) => l.name).join(',') };
    });
  };

  /** `github.assign`. */
  readonly assign: Reaction = async (job) => {
    const path = issuePath(job.params);
    const assignee = textOf(job.params, 'assignee', 39);
    return await this.github.withToken(job.userId, async (token, api) => {
      const res = await api.request<{ assignees: { login: string }[] }>(
        token,
        'POST',
        `${path}/assignees`,
        { body: { assignees: [assignee] } },
      );
      const logins = res.data.assignees.map((a) => a.login);
      // GitHub answers 201 and silently drops someone who cannot be assigned.
      if (!logins.some((login) => login.toLowerCase() === assignee.toLowerCase())) {
        throw new ReactionError('assignee_not_assignable', `${assignee} cannot be assigned`, false);
      }
      return { assignees: logins.join(',') };
    });
  };

  /** `github.comment`. */
  readonly comment: Reaction = async (job) => {
    const path = issuePath(job.params);
    const body = textOf(job.params, 'body', 65_536);
    return await this.github.withToken(job.userId, async (token, api) => {
      const res = await api.request<{ id: number; html_url: string }>(
        token,
        'POST',
        `${path}/comments`,
        { body: { body } },
      );
      return { commentId: res.data.id, commentUrl: res.data.html_url };
    });
  };

  /** `github.create_issue`. Not deduplicated by GitHub, like `comment`: see the README. */
  readonly createIssue: Reaction = async (job) => {
    const path = `${repoPath(job.params)}/issues`;
    const title = textOf(job.params, 'title', 256);
    const body = optionalText(job.params, 'body', 65_536);
    const labels = labelsOf(job.params);
    return await this.github.withToken(job.userId, async (token, api) => {
      const res = await api.request<{ number: number; html_url: string }>(token, 'POST', path, {
        body: { title, ...(body ? { body } : {}), ...(labels.length ? { labels } : {}) },
      });
      return { number: res.data.number, url: res.data.html_url };
    });
  };

  /** `github.close_issue`: an optional comment first, then the close with its reason. */
  readonly closeIssue: Reaction = async (job) => {
    const path = issuePath(job.params);
    const comment = optionalText(job.params, 'comment', 65_536);
    const reason = job.params.reason === 'not_planned' ? 'not_planned' : 'completed';
    return await this.github.withToken(job.userId, async (token, api) => {
      if (comment)
        await api.request(token, 'POST', `${path}/comments`, { body: { body: comment } });
      const res = await api.request<{ state: string; html_url: string }>(token, 'PATCH', path, {
        body: { state: 'closed', state_reason: reason },
      });
      return { state: res.data.state, url: res.data.html_url };
    });
  };

  /** `github.request_review`. */
  readonly requestReview: Reaction = async (job) => {
    const path = `${repoPath(job.params)}/pulls/${numberOf(job.params, 'pullNumber')}`;
    const reviewer = textOf(job.params, 'reviewer', 39);
    return await this.github.withToken(job.userId, async (token, api) => {
      const res = await api.request<{
        requested_reviewers?: { login: string }[];
        html_url: string;
      }>(token, 'POST', `${path}/requested_reviewers`, { body: { reviewers: [reviewer] } });
      const logins = (res.data.requested_reviewers ?? []).map((r) => r.login);
      // Like assign: an answer without the reviewer means GitHub did not request them.
      if (!logins.some((login) => login.toLowerCase() === reviewer.toLowerCase())) {
        throw new ReactionError('reviewer_not_requestable', `${reviewer} cannot review it`, false);
      }
      return { reviewers: logins.join(','), url: res.data.html_url };
    });
  };

  /** By REAction id, as the engine names them in `reaction.job`. */
  get handlers(): Readonly<Record<string, Reaction>> {
    return {
      'github.add_label': this.addLabel,
      'github.assign': this.assign,
      'github.comment': this.comment,
      'github.create_issue': this.createIssue,
      'github.close_issue': this.closeIssue,
      'github.request_review': this.requestReview,
    };
  }
}
