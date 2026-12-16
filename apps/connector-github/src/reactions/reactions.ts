import { Injectable } from '@nestjs/common';
import { ReactionError } from '@area/connector-kit';
import type { KeyValues, Message } from '@area/contracts';
import { GitHubService } from '../github/github.service.ts';
import { numberOf, repositoryOf, textOf } from '../github/params.ts';

type Job = Message<'reaction.job.v1'>['payload'];
export type Reaction = (job: Job) => Promise<KeyValues>;

const issuePath = (params: KeyValues) => {
  const { owner, repo } = repositoryOf(params);
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${numberOf(params, 'issueNumber')}`;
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

  /** By REAction id, as the engine names them in `reaction.job`. */
  get handlers(): Readonly<Record<string, Reaction>> {
    return {
      'github.add_label': this.addLabel,
      'github.assign': this.assign,
      'github.comment': this.comment,
    };
  }
}
