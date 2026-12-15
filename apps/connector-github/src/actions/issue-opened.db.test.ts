// `pnpm test:db` (needs Docker): github.issue_opened polled through the kit's `handlePollTick`
// against a real PostgreSQL migrated with this connector's committed migrations, and a GitHub
// that answers from memory.
import { fileURLToPath } from 'node:url';
import { handlePollTick, migrateConnector } from '@area/connector-kit';
import type { Message } from '@area/contracts';
import type { Db } from '@area/db';
import { startPostgres, type TestPostgres } from '@area/db/testing';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { db } from '../db/db.ts';
import { outbox } from '../db/schema.ts';
import { answer, fakeGitHub } from '../test-support.ts';
import { IssueOpened } from './issue-opened.ts';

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
  const action = new IssueOpened(gh.api);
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
