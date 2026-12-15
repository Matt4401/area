// Acceptance scenarios of the workflow engine (epic #31): the engine of core and two connectors
// talk through a real RabbitMQ and PostgreSQL. Failure semantics: ADR-0024 and ADR-0008.
import { type WorkflowGraph, workflowGraph } from '@area/contracts';
import { asc, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import {
  nodeResults,
  nodeTries,
  outbox,
  runs,
} from '../../core/src/modules/engine/engine.schema.ts';
import {
  RETRY_DELAYS_MS,
  type RunningConnector,
  type Stack,
  startStack,
  until,
} from './harness.ts';

const TITLE = 'Crash on login';
const URL = 'https://example.test/issues/1';

/** ADR-0006's issue triage: a condition, then five reactions on the bug branch. */
const demo = workflowGraph.parse({
  nextNodeId: 8,
  nodes: {
    trigger: { kind: 'trigger', ref: 'github.issue_opened', params: {}, next: 'node_1' },
    node_1: {
      kind: 'condition',
      ref: null,
      params: {
        join: 'OR',
        rules: [
          { key: 'trigger.title', operator: 'contains', value: 'Crash' },
          { key: 'trigger.labels', operator: 'contains', value: 'bug' },
        ],
      },
      then: 'node_2',
      else: 'node_7',
    },
    node_2: { kind: 'reaction', ref: 'github.add_label', params: { label: 'bug' }, next: 'node_3' },
    node_3: { kind: 'reaction', ref: 'github.assign', params: { to: 'lead' }, next: 'node_4' },
    node_4: {
      kind: 'reaction',
      ref: 'github.comment',
      params: { text: 'Thanks, we look at "{{ trigger.title }}"' },
      next: 'node_5',
    },
    node_5: {
      kind: 'reaction',
      ref: 'discord.send_message',
      params: { channel: 'bugs', text: '{{ trigger.title }} {{ trigger.url }}' },
      next: 'node_6',
    },
    node_6: {
      kind: 'reaction',
      ref: 'discord.send_dm',
      params: { to: 'lead', text: '{{ trigger.title }}' },
      next: null,
    },
    node_7: {
      kind: 'reaction',
      ref: 'discord.send_message',
      params: { channel: 'general', text: '{{ trigger.title }} {{ trigger.url }}' },
      next: null,
    },
  },
});

/** trigger → one Discord message, built from `params`. */
const notify = (params: Record<string, unknown>): WorkflowGraph =>
  workflowGraph.parse({
    nextNodeId: 2,
    nodes: {
      trigger: { kind: 'trigger', ref: 'github.issue_opened', params: {}, next: 'node_1' },
      node_1: { kind: 'reaction', ref: 'discord.send_message', params, next: 'node_2' },
      node_2: { kind: 'reaction', ref: 'discord.send_dm', params: {}, next: null },
    },
  });

let stack: Stack;
let discord: RunningConnector | undefined;

beforeAll(async () => {
  stack = await startStack();
});
afterAll(() => stack?.stop());
afterEach(async () => {
  await discord?.close();
  discord = undefined;
  stack.stub.reset();
});

/** Fires `data` at a new workflow and waits for its run to end. */
async function runWorkflow(graph: WorkflowGraph, data: Record<string, unknown>) {
  const workflowId = stack.addWorkflow(graph);
  await stack.fire(workflowId, data as never);
  return { workflowId, ...(await finished(workflowId)) };
}

async function finished(workflowId: string, timeoutMs = 20_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const [run] = await stack.engineDb.select().from(runs).where(eq(runs.workflowId, workflowId));
    if (run && run.status !== 'running') return { run, ...(await nodes(run.id)) };
    if (Date.now() > end) throw new Error(`run of ${workflowId} did not end: ${run?.status}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function nodes(runId: string) {
  const rows = await stack.engineDb.select().from(nodeResults).where(eq(nodeResults.runId, runId));
  const tries = await stack.engineDb
    .select()
    .from(nodeTries)
    .where(eq(nodeTries.runId, runId))
    .orderBy(asc(nodeTries.nodeId), asc(nodeTries.try));
  return { byId: Object.fromEntries(rows.map((r) => [r.nodeId, r])), tries };
}

const DLQ = 'connector.discord.dlq';

/** Dead letters the engine sent for a run. Read from its outbox: written with the run's failure. */
async function deadLetters(runId: string) {
  const rows = await stack.engineDb.select().from(outbox).where(eq(outbox.queue, DLQ));
  return rows.filter((r) => JSON.stringify(r.message).includes(runId));
}

const failDiscord = (status: number) => {
  stack.stub.reply = (path) =>
    path.startsWith('discord.') ? { status } : { status: 200, body: {} };
};

test('the demo workflow runs end to end and records every node', async () => {
  discord = await stack.startConnector('discord');
  const { run, byId } = await runWorkflow(demo, {
    title: TITLE,
    url: URL,
    labels: ['bug'],
  });

  expect(run.status).toBe('succeeded');
  // The bug branch ran in order; the other branch was skipped.
  expect(stack.stub.calls.map((c) => c.path)).toEqual([
    'github.add_label',
    'github.assign',
    'github.comment',
    'discord.send_message',
    'discord.send_dm',
  ]);
  expect(stack.stub.calls[3]!.body).toEqual({ channel: 'bugs', text: `${TITLE} ${URL}` });
  expect(Object.fromEntries(Object.entries(byId).map(([id, r]) => [id, r.status]))).toEqual({
    trigger: 'succeeded',
    node_1: 'succeeded',
    node_2: 'succeeded',
    node_3: 'succeeded',
    node_4: 'succeeded',
    node_5: 'succeeded',
    node_6: 'succeeded',
    node_7: 'skipped',
  });
  expect(byId.node_1!.decision).toBeTruthy();
  expect(byId.node_5!.input).toMatchObject({ value: { text: `${TITLE} ${URL}` } });
  for (const id of ['node_2', 'node_3', 'node_4', 'node_5', 'node_6']) {
    expect(byId[id]!.output, id).toBeTruthy();
  }
});

test('Discord failing is retried 3 times, then the run fails with a dead letter', async () => {
  discord = await stack.startConnector('discord');
  failDiscord(503);
  const { run, byId, tries } = await runWorkflow(demo, { title: TITLE, url: URL, labels: [] });

  expect(run.status).toBe('failed');
  // 1 try + 3 retries, all recorded with their error.
  expect(stack.stub.calls.filter((c) => c.path === 'discord.send_message')).toHaveLength(4);
  const discordTries = tries.filter((t) => t.nodeId === 'node_5');
  expect(discordTries.map((t) => t.try)).toEqual([1, 2, 3, 4]);
  expect(discordTries.map((t) => t.errorCode)).toEqual(Array(4).fill('upstream_unavailable'));
  expect(discordTries.map((t) => t.delayMs)).toEqual([...RETRY_DELAYS_MS, null]);
  expect(byId.node_5).toMatchObject({
    status: 'failed',
    deadLettered: true,
    error: { retryable: true },
  });
  // The node after the failure never ran.
  expect(byId.node_6!.status).toBe('canceled');
  expect(stack.stub.calls.some((c) => c.path === 'discord.send_dm')).toBe(false);
  // The job went to the dead-letter queue, with the run's failure, and the broker holds it.
  expect(await deadLetters(run.id)).toHaveLength(1);
  const dead = await until(async () => {
    const messages = await stack.peek(DLQ);
    return messages.length > 0 && messages;
  });
  expect(JSON.stringify(dead)).toContain(run.id);
});

test('a permanent Discord error is not retried and not dead-lettered', async () => {
  discord = await stack.startConnector('discord');
  failDiscord(400);
  const { run, byId } = await runWorkflow(demo, { title: TITLE, url: URL, labels: [] });

  expect(run.status).toBe('failed');
  expect(stack.stub.calls.filter((c) => c.path === 'discord.send_message')).toHaveLength(1);
  expect(byId.node_5).toMatchObject({ status: 'failed', deadLettered: false });
  expect(await deadLetters(run.id)).toHaveLength(0);
});

describe('a connector that restarts during a run', () => {
  test('after the effect, before the ack: the job is not lost and not sent twice', async () => {
    // The first process calls Discord, then dies before it reports: the broker redelivers.
    let died!: () => void;
    const reachedEffect = new Promise<void>((resolve) => (died = resolve));
    discord = await stack.startConnector('discord', {
      afterEffect: () => {
        died();
        return new Promise<never>(() => {}); // never returns: the process is gone
      },
    });
    const workflowId = stack.addWorkflow(notify({ text: 'hello' }));
    await stack.fire(workflowId, {});
    await reachedEffect;
    await discord.close();

    discord = await stack.startConnector('discord');
    const { run, byId } = await finished(workflowId);

    // Sent once. The restarted connector cannot know whether the effect happened, so it reports
    // `interrupted` instead of sending again, and the engine is not left waiting.
    expect(stack.stub.calls.filter((c) => c.path === 'discord.send_message')).toHaveLength(1);
    expect(run.status).toBe('failed');
    expect(byId.node_1).toMatchObject({ status: 'failed', error: { code: 'interrupted' } });
    expect(byId.node_2!.status).toBe('canceled');
  });

  test('before the job is taken: the job waits and runs once', async () => {
    const workflowId = stack.addWorkflow(notify({ text: 'hello' }));
    await stack.fire(workflowId, {});
    // No Discord connector yet: the job waits in its queue.
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(stack.stub.calls).toHaveLength(0);

    discord = await stack.startConnector('discord');
    const { run } = await finished(workflowId);
    expect(run.status).toBe('succeeded');
    expect(stack.stub.calls.map((c) => c.path)).toEqual([
      'discord.send_message',
      'discord.send_dm',
    ]);
  });
});

test('a missing key fails the node at once with missing_key', async () => {
  discord = await stack.startConnector('discord');
  const { run, byId, tries } = await runWorkflow(notify({ text: '{{ trigger.nothing }}' }), {
    title: TITLE,
  });

  expect(run.status).toBe('failed');
  expect(byId.node_1).toMatchObject({
    status: 'failed',
    error: { code: 'missing_key', retryable: false },
  });
  expect(byId.node_2!.status).toBe('canceled');
  // No job was sent, so nothing was retried.
  expect(stack.stub.calls).toHaveLength(0);
  expect(tries).toHaveLength(0);
});

test('a value holding template syntax or code reaches the reaction as plain data', async () => {
  discord = await stack.startConnector('discord');
  const hostile = '{{ trigger.secret }} ${process.exit(1)} {{ constructor.constructor("x")() }}';
  const { run } = await runWorkflow(notify({ text: 'Issue: {{ trigger.title }}' }), {
    title: hostile,
    secret: 'must not appear',
  });

  expect(run.status).toBe('succeeded');
  expect(stack.stub.calls[0]).toEqual({
    path: 'discord.send_message',
    body: { text: `Issue: ${hostile}` },
  });
});
