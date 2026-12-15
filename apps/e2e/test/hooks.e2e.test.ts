// Acceptance scenarios of the hooks (epic #32, ADR-0025): core's real scheduler sweep ticks a
// GitHub connector that polls a stand-in API through connector-kit, and the engine runs the
// workflow. No client is involved at any point: nothing here opens an HTTP session on core.
import { outbox, triggerEvents } from '@area/messaging/tables';
import { type WorkflowGraph, workflowGraph } from '@area/contracts';
import { eq, isNull } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import { runs } from '../../core/src/modules/engine/engine.schema.ts';
import { type RunningConnector, type Stack, startStack, until } from './harness.ts';

/** A new issue → a Discord message with its title. */
const notify = (): WorkflowGraph =>
  workflowGraph.parse({
    nextNodeId: 2,
    nodes: {
      trigger: { kind: 'trigger', ref: 'github.issue_opened', params: {}, next: 'node_1' },
      node_1: {
        kind: 'reaction',
        ref: 'discord.send_message',
        params: { channel: 'bugs', text: '{{ trigger.title }}' },
        next: null,
      },
    },
  });

let stack: Stack;
let discord: RunningConnector;
const created: string[] = [];

beforeAll(async () => {
  stack = await startStack();
  discord = await stack.startConnector('discord');
});
afterAll(async () => {
  await discord?.close();
  await stack?.stop();
});
afterEach(() => {
  // Each scenario polls only its own workflows.
  for (const id of created.splice(0)) stack.setEnabled(id, false);
  stack.credentials.revoked.clear();
  stack.stub.reset();
});

const workflow = () => {
  const id = stack.addWorkflow(notify());
  created.push(id);
  return id;
};
let issueId = 0;
const openIssue = (title: string) =>
  stack.issues.push({ id: ++issueId, title, createdAt: new Date() });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const polls = () => stack.stub.calls.filter((call) => call.path === 'github.issues').length;
const runsOf = (workflowId: string) =>
  stack.engineDb.select().from(runs).where(eq(runs.workflowId, workflowId));
/** The issue title each run of `workflowId` started from (the stored trigger payload). */
const titles = async (workflowId: string) =>
  (await runsOf(workflowId)).map((run) => (run.trigger?.value as { title?: string })?.title);

/** Sweeps, and waits for the GitHub connector to poll `n` more times. */
async function pollOnce(n = 1) {
  const before = polls();
  await stack.sweep();
  await until(() => polls() >= before + n);
}

/** Waits until what the connector detected reached the engine. */
async function settle() {
  const db = stack.connectorDb('github');
  await until(
    async () => (await db.select().from(outbox).where(isNull(outbox.sentAt))).length === 0,
  );
  await sleep(1_000);
}

test('a new issue starts the workflow, with every client closed', async () => {
  const id = workflow();
  openIssue('Crash on login');
  await pollOnce();
  await until(async () => (await runsOf(id)).length === 1);
  expect(await titles(id)).toEqual(['Crash on login']);
  // The REAction ran too: the run is complete with no client ever involved.
  await until(() => stack.stub.calls.some((call) => call.path === 'discord.send_message'));
});

test('one issue starts exactly one run, across later polls and a connector restart', async () => {
  const id = workflow();
  openIssue('Only once');
  await pollOnce();
  await until(async () => (await runsOf(id)).length === 1);

  // A second instance shares the queue and the database, then dies.
  const second = await stack.startConnector('github');
  await pollOnce();
  await second.close();
  // A fresh process starts: the cursor and the keys survived in the connector's database.
  const restarted = await stack.startConnector('github');
  await pollOnce();
  await settle();
  await restarted.close();

  expect(await titles(id)).toEqual(['Only once']);
  const keys = await stack
    .connectorDb('github')
    .select()
    .from(triggerEvents)
    .where(eq(triggerEvents.triggerId, id));
  expect(keys.map((row) => row.eventKey)).toEqual([`issue:${issueId}`]);
});

test('a duplicated event.detected message gives exactly one run', async () => {
  const id = workflow();
  await stack.fire(id, { title: 'Twice' }, 'issue:dup');
  await stack.fire(id, { title: 'Twice' }, 'issue:dup');
  await until(async () => (await runsOf(id)).length === 1);
  await sleep(1_000);
  expect(await runsOf(id)).toHaveLength(1);
});

test('a disabled workflow is not polled and gets no run', async () => {
  const id = workflow();
  await pollOnce();
  stack.setEnabled(id, false);
  openIssue('Nobody listens');
  const before = polls();
  expect(await stack.sweep()).toBe(0);
  await sleep(1_000);
  expect(polls()).toBe(before);
  expect(await runsOf(id)).toHaveLength(0);
});

test('after a re-enable, issues from the disabled period give no run', async () => {
  const id = workflow();
  await pollOnce();
  stack.setEnabled(id, false);
  openIssue('While disabled');
  await stack.sweep();
  await sleep(10);
  stack.setEnabled(id, true);
  openIssue('After re-enable');
  await pollOnce();
  await until(async () => (await runsOf(id)).length === 1);
  await settle();
  expect(await titles(id)).toEqual(['After re-enable']);
});

test('an event for an unknown trigger id creates no run', async () => {
  const unknown = crypto.randomUUID();
  await stack.fire(unknown, { title: 'Ghost' });
  await sleep(1_000);
  expect(await runsOf(unknown)).toHaveLength(0);
});

test('a revoked connection gives no run and no API call, and fires again after a reconnect', async () => {
  const id = workflow();
  stack.credentials.revoked.add(stack.userId);
  openIssue('Waiting for a reconnect');
  const before = { polls: polls(), tokens: stack.credentials.tokenRequests };
  await stack.sweep();
  await until(() => stack.credentials.tokenRequests > before.tokens);
  await sleep(500);
  expect(polls()).toBe(before.polls);
  expect(await runsOf(id)).toHaveLength(0);

  // The user reconnects GitHub: polling resumes from the kept cursor.
  stack.credentials.revoked.clear();
  await pollOnce();
  await until(async () => (await runsOf(id)).length === 1);
  expect(await titles(id)).toEqual(['Waiting for a reconnect']);
});
