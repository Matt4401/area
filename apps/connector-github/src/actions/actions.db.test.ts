// `pnpm test:db` (needs Docker): github.issue_opened polled through the kit's `handlePollTick`
// against a real PostgreSQL migrated with this connector's committed migrations, and a GitHub
// that answers from memory.
import { fileURLToPath } from 'node:url';
import { handlePollTick, migrateConnector, type PollFunction } from '@area/connector-kit';
import type { Message } from '@area/contracts';
import type { Db } from '@area/db';
import { startPostgres, type TestPostgres } from '@area/db/testing';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { db } from '../db/db.ts';
import { outbox } from '../db/schema.ts';
import { answer, fakeGitHub } from '../test-support.ts';
import { issueOpened, pullRequestOpened, releasePublished, workflowRunFailed } from './actions.ts';

const migrationsFolder = fileURLToPath(new URL('../db/migrations', import.meta.url));
let pg: TestPostgres;
let database: Db;

beforeAll(async () => {
  pg = await startPostgres([db.name]);
  await migrateConnector({ db, migrationsFolder, env: pg.env(), log: () => {} });
  database = drizzle({
    connection: { connectionString: pg.url(db.name, 'runtime'), max: 3 },
  }) as Db;
}, 120_000);
afterAll(async () => {
  await (database as unknown as { $client: { end(): Promise<void> } }).$client.end();
  await pg?.stop();
});

const ENABLED_AT = '2026-12-15T09:00:00.000Z';
const issue = (number: number, over: Record<string, unknown> = {}) => ({
  id: 1000 + number,
  number,
  title: `Issue ${number}`,
  body: 'It crashes.',
  html_url: `https://github.com/acme/app/issues/${number}`,
  created_at: '2026-12-15T10:00:00Z',
  user: { login: 'ada' },
  labels: [{ name: 'bug' }, { name: 'ui' }],
  ...over,
});
const before = (number: number) => issue(number, { created_at: '2026-12-15T08:00:00Z' });

/** A trigger, a GitHub whose issues can change between ticks, and a way to tick. */
function setup(repository = 'acme/app') {
  const triggerId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const state: {
    issues: unknown[];
    etag: string;
    status: number;
    headers: Record<string, string>;
  } = { issues: [], etag: '"v1"', status: 200, headers: {} };
  const gh = fakeGitHub(({ headers }) => {
    if (state.status !== 200) return answer(state.status, {}, state.headers);
    if (headers['if-none-match'] === state.etag) return answer(304, null, { etag: state.etag });
    return answer(200, state.issues, { etag: state.etag });
  });
  const action = { poll: issueOpened(gh.api) };
  const tokens = {
    forUser: () => Promise.resolve('ghu_test'),
    reportRejected: vi.fn(() => Promise.resolve()),
  };
  const tick = (over: { repository?: string; maxEvents?: number; now?: Date } = {}) =>
    handlePollTick(
      database,
      {
        triggerId,
        userId,
        action: 'github.issue_opened',
        params: { repository: over.repository ?? repository },
        enabledAt: ENABLED_AT,
        expiresAt: '2099-01-01T00:00:00.000Z',
      },
      { poll: action.poll, tokens, maxEvents: over.maxEvents, now: over.now && (() => over.now!) },
    );
  const events = async () =>
    (await database.select().from(outbox))
      .map((r) => r.message as Message<'event.detected.v1'>)
      .filter((m) => m.payload.triggerId === triggerId);
  return { triggerId, state, tick, events, gh, tokens };
}

describe('github.issue_opened', () => {
  test('only issues created since the trigger was enabled fire', async () => {
    const t = setup();
    t.state.issues = [issue(5), issue(4), before(3), before(2)];
    expect(await t.tick()).toEqual({ status: 'polled', emitted: 2 });
    expect((await t.events()).map((m) => m.payload.eventKey)).toEqual(['issue:1004', 'issue:1005']);
  });

  test('an issue gives one event with exactly the declared keys, and replaying adds none', async () => {
    const t = setup();
    t.state.issues = [before(5)];
    await t.tick();
    t.state.issues = [issue(6), before(5)];
    t.state.etag = '"v2"';
    await t.tick();
    const sent = await t.events();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.payload).toEqual({
      triggerId: t.triggerId,
      eventKey: 'issue:1006',
      data: {
        title: 'Issue 6',
        body: 'It crashes.',
        url: 'https://github.com/acme/app/issues/6',
        number: 6,
        author: 'ada',
        labels: 'bug,ui',
        createdAt: '2026-12-15T10:00:00Z',
      },
    });
    await t.tick();
    t.state.etag = '"v3"'; // the list changed (an edit): GitHub answers 200 with the same issues
    await t.tick();
    expect(await t.events()).toHaveLength(1);
  });

  test('several new issues leave oldest first, and pull requests are not issues', async () => {
    const t = setup();
    t.state.issues = [issue(4), issue(3, { pull_request: {} }), issue(2), issue(1)];
    await t.tick();
    expect((await t.events()).map((m) => m.payload.eventKey)).toEqual([
      'issue:1001',
      'issue:1002',
      'issue:1004',
    ]);
  });

  test('an issue edited later is not reported again', async () => {
    const t = setup();
    t.state.issues = [issue(2), issue(1)];
    await t.tick();
    t.state.issues = [issue(2, { title: 'Edited' }), issue(1)];
    t.state.etag = '"v2"';
    await t.tick();
    expect(await t.events()).toHaveLength(2);
  });

  test('an unchanged repository costs a conditional request and emits nothing', async () => {
    const t = setup();
    t.state.issues = [issue(1)];
    await t.tick();
    expect(await t.tick()).toEqual({ status: 'polled', emitted: 0 });
    expect(t.gh.calls.at(-1)!.headers['if-none-match']).toBe('"v1"');
    expect(await t.events()).toHaveLength(1);
  });

  test('more issues than one poll may send come on the next polls, none lost', async () => {
    const t = setup();
    t.state.issues = [issue(5), issue(4), issue(3), issue(2), issue(1)];
    expect(await t.tick({ maxEvents: 2 })).toEqual({ status: 'polled', emitted: 2 });
    expect(await t.tick({ maxEvents: 2 })).toEqual({ status: 'polled', emitted: 2 });
    expect(await t.tick({ maxEvents: 2 })).toEqual({ status: 'polled', emitted: 1 });
    expect((await t.events()).map((m) => m.payload.eventKey)).toEqual([
      'issue:1001',
      'issue:1002',
      'issue:1003',
      'issue:1004',
      'issue:1005',
    ]);
    // Cut short, a `304` must not hide what is waiting: the poll after a truncated one is unconditional.
    expect(t.gh.calls[1]!.headers['if-none-match']).toBeUndefined();
  });

  test('a cursor of another repository is not reused', async () => {
    const t = setup('acme/app');
    t.state.issues = [issue(9)];
    await t.tick();
    t.state.issues = [issue(2), issue(1)];
    t.state.etag = '"other"';
    await t.tick({ repository: 'acme/other' });
    expect((await t.events()).map((m) => m.payload.eventKey)).toEqual([
      'issue:1009',
      'issue:1001',
      'issue:1002',
    ]);
  });

  test('a GitHub failure moves nothing: the next poll finds the issue', async () => {
    const t = setup();
    t.state.issues = [issue(1)];
    await t.tick();
    t.state.status = 503;
    expect(await t.tick()).toMatchObject({ status: 'failed' });
    t.state.status = 200;
    t.state.issues = [issue(2), issue(1)];
    t.state.etag = '"v2"';
    await t.tick();
    expect((await t.events()).map((m) => m.payload.eventKey)).toEqual(['issue:1001', 'issue:1002']);
  });

  test('a rejected token is reported, and a rate limit pauses the ticks until GitHub lets us in', async () => {
    const t = setup();
    t.state.issues = [issue(1)];
    t.state.status = 401;
    expect(await t.tick()).toMatchObject({ status: 'no_token' });
    expect(t.tokens.reportRejected).toHaveBeenCalledOnce();

    const limited = setup();
    limited.state.issues = [issue(1)];
    limited.state.status = 429;
    limited.state.headers = { 'retry-after': '120' };
    const start = new Date('2026-12-15T11:00:00Z');
    await limited.tick({ now: start });
    const calls = limited.gh.calls.length;
    expect(await limited.tick({ now: new Date(start.getTime() + 60_000) })).toEqual({
      status: 'waiting',
    });
    expect(limited.gh.calls).toHaveLength(calls);
    limited.state.status = 200;
    expect(await limited.tick({ now: new Date(start.getTime() + 121_000) })).toMatchObject({
      status: 'polled',
    });
  });
});

/** A trigger of any Action, against a GitHub that answers `state.body` on every path. */
function trigger(
  make: (api: ReturnType<typeof fakeGitHub>['api']) => PollFunction,
  params: Record<string, string>,
) {
  const triggerId = crypto.randomUUID();
  const state: { body: unknown; etag: string } = { body: [], etag: '"a"' };
  const gh = fakeGitHub(({ headers }) =>
    headers['if-none-match'] === state.etag
      ? answer(304, null, { etag: state.etag })
      : answer(200, state.body, { etag: state.etag }),
  );
  const poll = make(gh.api);
  const tick = () =>
    handlePollTick(
      database,
      {
        triggerId,
        userId: crypto.randomUUID(),
        action: 'github.any',
        params,
        enabledAt: ENABLED_AT,
        expiresAt: '2099-01-01T00:00:00.000Z',
      },
      {
        poll,
        tokens: {
          forUser: () => Promise.resolve('ghu_test'),
          reportRejected: () => Promise.resolve(),
        },
      },
    );
  const events = async () =>
    (await database.select().from(outbox))
      .map((r) => r.message as Message<'event.detected.v1'>)
      .filter((m) => m.payload.triggerId === triggerId);
  return { state, tick, events, gh };
}

describe('github.pull_request_opened', () => {
  const pr = (number: number, over: Record<string, unknown> = {}) => ({
    id: 5000 + number,
    number,
    title: `PR ${number}`,
    body: 'Fixes the crash.',
    html_url: `https://github.com/acme/app/pull/${number}`,
    created_at: '2026-12-15T10:00:00Z',
    draft: false,
    user: { login: 'ada' },
    head: { ref: 'fix/crash' },
    base: { ref: 'main' },
    ...over,
  });

  test('a pull request opened since the trigger was enabled fires once, with the declared keys', async () => {
    const t = trigger(pullRequestOpened, { repository: 'acme/app' });
    t.state.body = [pr(8, { draft: true }), pr(7, { created_at: '2026-12-15T08:00:00Z' })];
    await t.tick();
    t.state.etag = '"b"';
    await t.tick();
    const sent = await t.events();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.payload).toMatchObject({
      eventKey: 'pull_request:5008',
      data: {
        title: 'PR 8',
        number: 8,
        author: 'ada',
        branch: 'fix/crash',
        baseBranch: 'main',
        draft: true,
        url: 'https://github.com/acme/app/pull/8',
      },
    });
    expect(t.gh.calls[0]!.url.pathname).toBe('/repos/acme/app/pulls');
  });
});

describe('github.workflow_run_failed', () => {
  const run = (id: number, failedAt: string, over: Record<string, unknown> = {}) => ({
    id,
    run_attempt: 1,
    run_number: id - 100,
    name: 'CI',
    head_branch: 'main',
    head_sha: 'abc123',
    html_url: `https://github.com/acme/app/actions/runs/${id}`,
    updated_at: failedAt,
    actor: { login: 'ada' },
    ...over,
  });

  test('each failed run since the trigger was enabled fires once, oldest failure first', async () => {
    const t = trigger(workflowRunFailed, { repository: 'acme/app' });
    t.state.body = {
      workflow_runs: [
        run(203, '2026-12-15T10:05:00Z'),
        run(201, '2026-12-15T10:07:00Z'), // started earlier, failed later
        run(200, '2026-12-15T08:00:00Z'), // before the trigger
      ],
    };
    await t.tick();
    await t.tick();
    expect((await t.events()).map((m) => m.payload.eventKey)).toEqual(['run:203:1', 'run:201:1']);
    expect((await t.events())[0]!.payload.data).toMatchObject({
      workflow: 'CI',
      branch: 'main',
      commit: 'abc123',
      author: 'ada',
      runNumber: 103,
      failedAt: '2026-12-15T10:05:00Z',
    });
    expect(Object.fromEntries(t.gh.calls[0]!.url.searchParams)).toMatchObject({
      status: 'failure',
    });
  });

  test('a re-run that fails again is a new event', async () => {
    const t = trigger(workflowRunFailed, { repository: 'acme/app' });
    t.state.body = { workflow_runs: [run(300, '2026-12-15T10:00:00Z')] };
    await t.tick();
    t.state.body = { workflow_runs: [run(300, '2026-12-15T10:20:00Z', { run_attempt: 2 })] };
    t.state.etag = '"b"';
    await t.tick();
    expect((await t.events()).map((m) => m.payload.eventKey)).toEqual(['run:300:1', 'run:300:2']);
  });

  test('the branch filter goes to GitHub', async () => {
    const t = trigger(workflowRunFailed, { repository: 'acme/app', branch: 'main' });
    await t.tick();
    expect(t.gh.calls[0]!.url.searchParams.get('branch')).toBe('main');
  });
});

describe('github.release_published', () => {
  const release = (id: number, publishedAt: string | null, over: Record<string, unknown> = {}) => ({
    id,
    tag_name: `v1.${id}.0`,
    name: `Version 1.${id}`,
    body: 'New things.',
    html_url: `https://github.com/acme/app/releases/tag/v1.${id}.0`,
    draft: publishedAt === null,
    prerelease: false,
    published_at: publishedAt,
    author: { login: 'ada' },
    ...over,
  });

  test('a published release fires once; drafts and older releases do not', async () => {
    const t = trigger(releasePublished, { repository: 'acme/app' });
    t.state.body = [
      release(3, null),
      release(2, '2026-12-15T10:00:00Z'),
      release(1, '2026-12-14T10:00:00Z'),
    ];
    await t.tick();
    t.state.etag = '"b"';
    await t.tick();
    const sent = await t.events();
    expect(sent.map((m) => m.payload.eventKey)).toEqual(['release:2']);
    expect(sent[0]!.payload.data).toMatchObject({
      tag: 'v1.2.0',
      name: 'Version 1.2',
      notes: 'New things.',
      prerelease: false,
      author: 'ada',
      publishedAt: '2026-12-15T10:00:00Z',
    });
  });

  test('a draft published later fires then', async () => {
    const t = trigger(releasePublished, { repository: 'acme/app' });
    t.state.body = [release(4, null)];
    await t.tick();
    t.state.body = [release(4, '2026-12-15T11:00:00Z')];
    t.state.etag = '"b"';
    await t.tick();
    expect((await t.events()).map((m) => m.payload.eventKey)).toEqual(['release:4']);
  });
});
