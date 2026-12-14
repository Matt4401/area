import { describe, expect, test } from 'vitest';
import { decision, nodeResult, payload, run, runSummary, tryRecord } from '../index.js';

const uuid = () => crypto.randomUUID();
const at = '2026-12-14T10:00:00.000Z';

const result = {
  nodeId: 'node_1',
  attempt: 1,
  status: 'succeeded',
  input: { value: { text: 'hi' }, truncated: false, sizeBytes: 13 },
  output: { value: { id: '1' }, truncated: false, sizeBytes: 9 },
  decision: null,
  error: null,
  tries: [{ number: 1, startedAt: at, durationMs: 120, errorCode: null, delayMs: null }],
  deadLettered: false,
  skippedBy: null,
  logs: ['sent'],
  startedAt: at,
  finishedAt: at,
};
const summary = {
  id: uuid(),
  workflowId: uuid(),
  version: 2,
  status: 'running',
  attempt: 1,
  startedAt: at,
  finishedAt: null,
  nodeStatuses: { trigger: 'succeeded', node_1: 'running' },
};

describe('payload', () => {
  test.each([
    { value: 1, truncated: false, sizeBytes: 1 },
    { value: null, truncated: false, sizeBytes: 4 },
    { truncated: true, sizeBytes: 70_000 },
  ])('%j is valid', (p) => expect(payload.safeParse(p).success).toBe(true));

  test.each([
    { truncated: false, sizeBytes: 1 },
    { value: 'x', truncated: true, sizeBytes: 70_000 },
    { value: 1, truncated: false, sizeBytes: -1 },
    { value: 1, truncated: false, sizeBytes: 1, extra: 1 },
  ])('%j is rejected', (p) => expect(payload.safeParse(p).success).toBe(false));
});

describe('decision', () => {
  const ok = {
    join: 'AND',
    rules: [{ key: 'trigger.n', operator: 'gt', value: 3, actual: 5, matched: true }],
    branch: 'then',
  };
  test('a failed rule leaves no branch', () =>
    expect(
      decision.safeParse({
        join: 'AND',
        rules: [
          {
            key: 'trigger.n',
            operator: 'gt',
            value: 3,
            actual: 'x',
            matched: false,
            error: 'type_mismatch',
          },
        ],
        branch: null,
      }).success,
    ).toBe(true));
  test('a decision with its rules parses', () => expect(decision.safeParse(ok).success).toBe(true));
  test('an unknown branch or a rule without `matched` is rejected', () => {
    expect(decision.safeParse({ ...ok, branch: 'maybe' }).success).toBe(false);
    expect(decision.safeParse({ ...ok, rules: [{ key: 'a', operator: 'eq' }] }).success).toBe(
      false,
    );
  });
});

describe('try', () => {
  test('a failed try with its delay parses', () =>
    expect(
      tryRecord.safeParse({
        number: 2,
        startedAt: at,
        durationMs: 5,
        errorCode: 'rate_limited',
        delayMs: 2000,
      }).success,
    ).toBe(true));
  test('try number 0 or a bad error code is rejected', () => {
    const t = { number: 1, startedAt: at, durationMs: 5, errorCode: null, delayMs: null };
    expect(tryRecord.safeParse({ ...t, number: 0 }).success).toBe(false);
    expect(tryRecord.safeParse({ ...t, errorCode: 'Bad Code' }).success).toBe(false);
  });
});

describe('node result', () => {
  test('a succeeded result parses', () => expect(nodeResult.safeParse(result).success).toBe(true));
  test('a failed, dead-lettered result parses', () =>
    expect(
      nodeResult.safeParse({
        ...result,
        status: 'failed',
        output: null,
        error: { code: 'timeout', message: 'no answer', retryable: true },
        deadLettered: true,
      }).success,
    ).toBe(true));
  test('a purged result (null payloads and logs) parses', () =>
    expect(nodeResult.safeParse({ ...result, input: null, output: null, logs: null }).success).toBe(
      true,
    ));
  test('an unknown status, a bad node id or attempt 0 is rejected', () => {
    expect(nodeResult.safeParse({ ...result, status: 'done' }).success).toBe(false);
    expect(nodeResult.safeParse({ ...result, nodeId: 'n1' }).success).toBe(false);
    expect(nodeResult.safeParse({ ...result, attempt: 0 }).success).toBe(false);
  });
});

describe('run', () => {
  test('a summary parses and holds no payload', () => {
    expect(runSummary.safeParse(summary).success).toBe(true);
    expect(runSummary.safeParse({ ...summary, trigger: null, nodes: [] }).success).toBe(false);
  });
  test('a run adds the trigger payload and the node results', () =>
    expect(
      run.safeParse({
        ...summary,
        trigger: { value: { title: 'Bug' }, truncated: false, sizeBytes: 15 },
        nodes: [result],
      }).success,
    ).toBe(true));
  test('an unknown run status or version 0 is rejected', () => {
    expect(runSummary.safeParse({ ...summary, status: 'canceled' }).success).toBe(false);
    expect(runSummary.safeParse({ ...summary, version: 0 }).success).toBe(false);
  });
});
