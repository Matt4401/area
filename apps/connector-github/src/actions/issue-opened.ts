import { Injectable } from '@nestjs/common';
import { PollError, type PolledEvent, type PollFunction, ReactionError } from '@area/connector-kit';
import { GitHubApi } from '../github/api.ts';
import { repositoryOf } from '../github/params.ts';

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

/** What `github.issue_opened` keeps between two polls. */
interface Cursor {
  /** The repository it belongs to: another one starts over. */
  repository: string;
  /** Highest issue or pull request number already dealt with (they share one numbering). */
  after: number;
  /** ETag of the newest page, when nothing is waiting: a `304` costs no rate limit. */
  etag: string | null;
}

const PAGE_SIZE = 100;
/** Pages read in one poll: 300 new issues in one interval is already far beyond a team's. */
const MAX_PAGES = 3;
/** The engine keeps at most 64 KB of a payload; a long issue body is cut here, not there. */
const MAX_BODY = 10_000;

const labelNames = (labels: Issue['labels']) =>
  labels.map((label) => (typeof label === 'string' ? label : (label.name ?? ''))).filter(Boolean);

/** The occurrence of one issue: the keys `github.issue_opened` declares in the manifest. */
export const issueEvent = (issue: Issue): PolledEvent => ({
  // The immutable id, not the number: it identifies this occurrence for good (ADR-0025).
  key: `issue:${issue.id}`,
  data: {
    title: issue.title,
    body: (issue.body ?? '').slice(0, MAX_BODY),
    url: issue.html_url,
    number: issue.number,
    author: issue.user?.login ?? '',
    // The manifest has no array type (ADR-0020): a comma-joined string.
    labels: labelNames(issue.labels).join(','),
    createdAt: issue.created_at,
  },
});

const cursorOf = (value: unknown, repository: string): Cursor | null => {
  const c = value as Partial<Cursor> | null;
  return c && c.repository === repository && typeof c.after === 'number'
    ? { repository, after: c.after, etag: typeof c.etag === 'string' ? c.etag : null }
    : null;
};

/**
 * `github.issue_opened`: a new issue on a repository, found by polling (#267). `handlePollTick`
 * (ADR-0025) calls it with the cursor it returned last time, locks the trigger, drops the keys
 * already emitted and sends each new event to the engine once.
 *
 * Only issues created since the trigger was enabled fire, so enabling a workflow on a repository
 * with 200 issues starts no run. The cursor is the highest number seen: an issue edited later is
 * not reported again, and the key `issue:<id>` backs it up.
 */
@Injectable()
export class IssueOpened {
  constructor(private readonly api: GitHubApi) {}

  readonly poll: PollFunction = async ({ params, accessToken, cursor, enabledAt, maxEvents }) => {
    if (!accessToken) throw new PollError('token_missing', 'no access token for GitHub');
    let target;
    try {
      target = repositoryOf(params);
    } catch (err) {
      // A bad parameter is the workflow's mistake: no cursor moves, and the next tick tries again.
      if (err instanceof ReactionError) throw new PollError(err.code, err.message);
      throw err;
    }
    const { owner, repo, full } = target;
    const previous = cursorOf(cursor, full);
    const after = previous?.after ?? 0;

    const issues: Issue[] = [];
    let etag: string | null = null;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const res = await this.api.request<Issue[]>(
        accessToken,
        'GET',
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues`,
        {
          query: { state: 'all', sort: 'created', direction: 'desc', per_page: PAGE_SIZE, page },
          // Only the newest page is conditional: if it did not change, nothing is new.
          etag: page === 1 ? (previous?.etag ?? undefined) : undefined,
        },
      );
      if (res.notModified) return { events: [], cursor };
      if (page === 1) etag = res.etag ?? null;
      issues.push(...res.data);
      const oldest = res.data.at(-1);
      if (
        res.data.length < PAGE_SIZE ||
        !oldest ||
        oldest.number <= after ||
        new Date(oldest.created_at) < enabledAt
      ) {
        break;
      }
    }

    const fresh = issues
      .filter(
        (issue) =>
          !issue.pull_request && issue.number > after && new Date(issue.created_at) >= enabledAt,
      )
      .sort((a, b) => a.number - b.number);
    const events = fresh.slice(0, maxEvents);
    const truncated = fresh.length > events.length;
    const highest = issues.reduce((max, issue) => Math.max(max, issue.number), after);
    const next: Cursor = {
      repository: full,
      // Cut short: carry on after the last issue sent. Otherwise nothing of what we read is new.
      after: truncated ? events[events.length - 1]!.number : highest,
      // With issues still waiting, a `304` next time would hide them.
      etag: truncated ? null : etag,
    };
    return { events: events.map(issueEvent), cursor: next };
  };
}
