import { PollError, type PolledEvent, type PollResult, ReactionError } from '@area/connector-kit';
import type { KeyValues } from '@area/contracts';
import type { GitHubApi } from '../github/api.ts';
import { repositoryOf } from '../github/params.ts';

/** What every GitHub Action gets from `handlePollTick` (ADR-0025). */
export interface PollInput {
  readonly api: GitHubApi;
  readonly accessToken: string | undefined;
  readonly params: KeyValues;
  readonly cursor: unknown;
  readonly enabledAt: Date;
  readonly maxEvents: number;
}

const PAGE_SIZE = 100;
/** Pages read in one poll: 300 new items in one interval is already far beyond a team's. */
const MAX_PAGES = 3;
/** The engine keeps at most 64 KB of a payload; long texts are cut here, not there. */
export const MAX_TEXT = 10_000;

export const cut = (text: string | null | undefined) => (text ?? '').slice(0, MAX_TEXT);

/** The token and the `owner/name` of a poll, or a `PollError`: a bad parameter moves no cursor. */
export function target(input: PollInput) {
  if (!input.accessToken) throw new PollError('token_missing', 'no access token for GitHub');
  try {
    return { token: input.accessToken, ...repositoryOf(input.params) };
  } catch (err) {
    if (err instanceof ReactionError) throw new PollError(err.code, err.message);
    throw err;
  }
}

export const repoPath = (owner: string, repo: string) =>
  `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

// ---------------------------------------------------------------------------------------------
// Numbered: issues and pull requests share one numbering, and a new one always gets a higher
// number. The cursor is the highest number seen, so an item edited later is never reported again.

interface NumberedCursor {
  /** What the cursor belongs to (the repository): another one starts over. */
  scope: string;
  after: number;
  /** ETag of the newest page, when nothing is waiting: a `304` costs no rate limit. */
  etag: string | null;
}

export interface Numbered {
  id: number;
  number: number;
  created_at: string;
}

const numberedCursor = (value: unknown, scope: string): NumberedCursor | null => {
  const c = value as (Partial<NumberedCursor> & { repository?: string }) | null;
  // `repository` is the field name of the first version of `github.issue_opened`.
  const owner = c?.scope ?? c?.repository;
  return c && owner === scope && typeof c.after === 'number'
    ? { scope, after: c.after, etag: typeof c.etag === 'string' ? c.etag : null }
    : null;
};

/**
 * Polls a list GitHub returns newest first (`sort=created&direction=desc`) and keeps what was
 * created since the trigger was enabled and above the cursor, oldest first. When more items wait
 * than one poll may send, the cursor stops after the last one sent and the next poll is
 * unconditional, so a `304` cannot hide the rest.
 */
export async function pollNumbered<T extends Numbered>(
  input: PollInput,
  options: {
    path: string;
    scope: string;
    token: string;
    keep: (item: T) => boolean;
    event: (item: T) => PolledEvent;
  },
): Promise<PollResult> {
  const previous = numberedCursor(input.cursor, options.scope);
  const after = previous?.after ?? 0;
  const items: T[] = [];
  let etag: string | null = null;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await input.api.request<T[]>(options.token, 'GET', options.path, {
      query: { state: 'all', sort: 'created', direction: 'desc', per_page: PAGE_SIZE, page },
      etag: page === 1 ? (previous?.etag ?? undefined) : undefined,
    });
    if (res.notModified) return { events: [], cursor: input.cursor };
    if (page === 1) etag = res.etag ?? null;
    items.push(...res.data);
    const oldest = res.data.at(-1);
    if (
      res.data.length < PAGE_SIZE ||
      !oldest ||
      oldest.number <= after ||
      new Date(oldest.created_at) < input.enabledAt
    ) {
      break;
    }
  }

  const fresh = items
    .filter(
      (item) =>
        options.keep(item) && item.number > after && new Date(item.created_at) >= input.enabledAt,
    )
    .sort((a, b) => a.number - b.number);
  const events = fresh.slice(0, input.maxEvents);
  const truncated = fresh.length > events.length;
  const highest = items.reduce((max, item) => Math.max(max, item.number), after);
  const next: NumberedCursor = {
    scope: options.scope,
    after: truncated ? events[events.length - 1]!.number : highest,
    etag: truncated ? null : etag,
  };
  return { events: events.map(options.event), cursor: next };
}

// ---------------------------------------------------------------------------------------------
// Timed: runs and releases are not numbered in creation order, so the cursor is a time (when the
// run failed, when the release was published). Items at the cursor's exact time are read again;
// the kit drops the keys it already emitted.

interface TimedCursor {
  scope: string;
  since: string | null;
  etag: string | null;
}

const timedCursor = (value: unknown, scope: string): TimedCursor | null => {
  const c = value as Partial<TimedCursor> | null;
  return c && c.scope === scope
    ? {
        scope,
        since: typeof c.since === 'string' ? c.since : null,
        etag: typeof c.etag === 'string' ? c.etag : null,
      }
    : null;
};

export async function pollTimed<T extends { id: number }>(
  input: PollInput,
  options: {
    path: string;
    query?: Readonly<Record<string, string | number>>;
    scope: string;
    token: string;
    /** The items of an answer (some endpoints wrap them, e.g. `{ workflow_runs: [...] }`). */
    list: (data: unknown) => T[];
    /** When the item happened, or null when it has not (a draft release). */
    timeOf: (item: T) => string | null;
    event: (item: T) => PolledEvent;
  },
): Promise<PollResult> {
  const previous = timedCursor(input.cursor, options.scope);
  const res = await input.api.request(options.token, 'GET', options.path, {
    query: { per_page: PAGE_SIZE, ...options.query },
    etag: previous?.etag ?? undefined,
  });
  if (res.notModified) return { events: [], cursor: input.cursor };

  const floor = Math.max(
    input.enabledAt.getTime(),
    previous?.since ? new Date(previous.since).getTime() : 0,
  );
  const fresh = options
    .list(res.data)
    .map((item) => ({ item, time: options.timeOf(item) }))
    .filter((x): x is { item: T; time: string } => x.time !== null)
    .filter(({ time }) => new Date(time).getTime() >= floor)
    .sort(
      (a, b) => new Date(a.time).getTime() - new Date(b.time).getTime() || a.item.id - b.item.id,
    );
  const kept = fresh.slice(0, input.maxEvents);
  const truncated = fresh.length > kept.length;
  const last = (truncated ? kept : fresh).at(-1)?.time ?? previous?.since ?? null;
  const next: TimedCursor = {
    scope: options.scope,
    since: last,
    etag: truncated ? null : (res.etag ?? null),
  };
  return { events: kept.map(({ item }) => options.event(item)), cursor: next };
}
