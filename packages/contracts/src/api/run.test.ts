import { describe, expect, test } from 'vitest';
import {
  attemptQuery,
  listRunsQuery,
  MAX_RUN_PAGE_SIZE,
  RUN_PAGE_SIZE,
  rerunRequest,
  runDetail,
  runPage,
  runSummary,
} from './run.js';

const at = '2026-12-14T10:00:00.000Z';
const summary = {
  id: crypto.randomUUID(),
  workflowId: crypto.randomUUID(),
  version: 2,
  status: 'failed',
  attempt: 1,
  trigger: { action: 'github.issue_opened', eventKey: '42' },
  startedAt: at,
  finishedAt: at,
  errorCode: 'upstream_unavailable',
};

describe('listRunsQuery', () => {
  test('defaults the page size and reads numbers from the query string', () => {
    expect(listRunsQuery.parse({})).toEqual({ limit: RUN_PAGE_SIZE });
    expect(listRunsQuery.parse({ limit: '5', status: 'failed' })).toEqual({
      limit: 5,
      status: 'failed',
    });
  });

  test.each([
    { limit: '0' },
    { limit: String(MAX_RUN_PAGE_SIZE + 1) },
    { limit: 'x' },
    { status: 'canceled' },
    { cursor: '' },
    { other: 1 },
  ])('%j is rejected', (query) => expect(listRunsQuery.safeParse(query).success).toBe(false));
});

describe('attemptQuery', () => {
  test('an attempt is optional and a positive integer', () => {
    expect(attemptQuery.parse({})).toEqual({});
    expect(attemptQuery.parse({ attempt: '2' })).toEqual({ attempt: 2 });
    expect(attemptQuery.safeParse({ attempt: '0' }).success).toBe(false);
  });
});

describe('runSummary and runPage', () => {
  test('a summary parses and holds no payload', () => {
    expect(runSummary.safeParse(summary).success).toBe(true);
    expect(
      runSummary.safeParse({ ...summary, trigger: { ...summary.trigger, data: 1 } }).success,
    ).toBe(false);
    expect(runSummary.safeParse({ ...summary, nodes: [] }).success).toBe(false);
  });

  test('a page has a nullable cursor', () => {
    expect(runPage.safeParse({ items: [summary], nextCursor: 'abc' }).success).toBe(true);
    expect(runPage.safeParse({ items: [], nextCursor: null }).success).toBe(true);
  });
});

describe('runDetail', () => {
  const detail = {
    ...summary,
    purgedAt: null,
    attempts: [
      {
        attempt: 1,
        mode: 'initial',
        version: 2,
        status: 'failed',
        debug: false,
        startedAt: at,
        finishedAt: at,
      },
    ],
    shownAttempt: 1,
    graph: {
      nextNodeId: 2,
      nodes: {
        trigger: { kind: 'trigger', ref: 'github.issue_opened', params: {}, next: 'node_1' },
        node_1: { kind: 'reaction', ref: 'discord.send_message', params: {}, next: null },
      },
    },
    nodes: [
      {
        nodeId: 'trigger',
        status: 'succeeded',
        startedAt: at,
        finishedAt: at,
        error: null,
        tries: 0,
        deadLettered: false,
        skippedBy: null,
        branch: null,
      },
      {
        nodeId: 'node_1',
        status: 'failed',
        startedAt: at,
        finishedAt: at,
        error: {
          code: 'upstream_unavailable',
          message: 'the service answered 503',
          retryable: true,
        },
        tries: 4,
        deadLettered: true,
        skippedBy: null,
        branch: null,
      },
    ],
  };

  test('a detail with its attempts and nodes parses', () =>
    expect(runDetail.safeParse(detail).success).toBe(true));

  test('a run has at least one attempt, and node statuses are known', () => {
    expect(runDetail.safeParse({ ...detail, attempts: [] }).success).toBe(false);
    expect(
      runDetail.safeParse({ ...detail, nodes: [{ ...detail.nodes[0], status: 'done' }] }).success,
    ).toBe(false);
  });
});

describe('rerunRequest', () => {
  test('defaults the options to false', () =>
    expect(rerunRequest.parse({ mode: 'failed' })).toEqual({
      mode: 'failed',
      useCurrentVersion: false,
      debug: false,
    }));

  test('keeps the options as sent; the server checks they fit the mode', () =>
    expect(rerunRequest.parse({ mode: 'failed', useCurrentVersion: true, debug: true })).toEqual({
      mode: 'failed',
      useCurrentVersion: true,
      debug: true,
    }));

  test.each([{}, { mode: 'some' }, { mode: 'all', debug: 'yes' }, { mode: 'all', from: 'node_1' }])(
    '%j is rejected',
    (body) => expect(rerunRequest.safeParse(body).success).toBe(false),
  );
});
