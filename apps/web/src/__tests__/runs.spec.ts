import {
  aboutJson,
  type NodeInspection,
  type RunDetail,
  type WorkflowGraph,
} from '@area/contracts';
import { screen, waitFor, within } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, type Mock, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { json, problem, renderApp, signedIn } from './render-app';

const WF = '7d3b1c5e-2f4a-4b6c-9d8e-0a1b2c3d4e5f';
const RUN = '2b1f6c3d-9a0e-4f5b-8c7d-6e5f4a3b2c1d';
const OLD = '3c2a7d4e-0b1f-4a6c-9d8e-7f6a5b4c3d2e';
const text = (en: string) => ({ en, fr: `${en} (fr)` });
const node = (id: string, label: string) => ({
  id,
  label: text(label),
  description: text(label),
  params: [],
  outputs: [],
});
const about = aboutJson.parse({
  schemaVersion: 1,
  generatedAt: '2026-12-14T14:00:00Z',
  services: [
    {
      schemaVersion: 1,
      name: 'github',
      version: '1.0.0',
      displayName: { en: 'GitHub' },
      description: { en: 'Code' },
      // eslint-disable-next-line no-restricted-syntax -- connector data, not a UI colour
      color: '#24292F',
      auth: { type: 'none' },
      actions: [node('github.issue_opened', 'Issue opened')],
      reactions: [node('github.add_label', 'Add a label')],
      iconUrl: null,
      available: true,
      lastSeenAt: '2026-12-14T13:00:00Z',
    },
    {
      schemaVersion: 1,
      name: 'discord',
      version: '1.0.0',
      displayName: { en: 'Discord' },
      description: { en: 'Chat' },
      // eslint-disable-next-line no-restricted-syntax -- connector data, not a UI colour
      color: '#5865F2',
      auth: { type: 'none' },
      actions: [],
      reactions: [node('discord.send_message', 'Send a message')],
      iconUrl: null,
      available: true,
      lastSeenAt: '2026-12-14T13:00:00Z',
    },
  ],
});

/** trigger → condition → then: add a label → send a message; else: nothing. */
const graph: WorkflowGraph = {
  nextNodeId: 4,
  nodes: {
    trigger: { kind: 'trigger', ref: 'github.issue_opened', params: {}, next: 'node_1' },
    node_1: {
      kind: 'condition',
      ref: null,
      params: { join: 'OR', rules: [{ key: 'trigger.title', operator: 'contains', value: 'bug' }] },
      then: 'node_2',
      else: 'node_4',
    },
    node_2: { kind: 'reaction', ref: 'github.add_label', params: {}, next: 'node_3' },
    node_3: { kind: 'reaction', ref: 'discord.send_message', params: {}, next: null },
    node_4: { kind: 'reaction', ref: 'discord.send_message', params: {}, next: null },
  },
};
const at = '2026-12-16T14:02:11.000Z';
const ended = '2026-12-16T14:02:42.000Z';
const runNode = (nodeId: string, status: string, extra: object = {}): RunDetail['nodes'][number] =>
  ({
    nodeId,
    status,
    startedAt: status === 'pending' || status === 'skipped' || status === 'canceled' ? null : at,
    finishedAt: status === 'succeeded' || status === 'failed' ? ended : null,
    error: null,
    tries: 0,
    deadLettered: false,
    skippedBy: null,
    branch: null,
    ...extra,
  }) as RunDetail['nodes'][number];
const detail = (extra: Partial<RunDetail> = {}): RunDetail =>
  ({
    id: RUN,
    workflowId: WF,
    version: 2,
    status: 'failed',
    attempt: 1,
    trigger: { action: 'github.issue_opened', eventKey: '57' },
    startedAt: at,
    finishedAt: ended,
    errorCode: 'discord_unavailable',
    purgedAt: null,
    attempts: [
      {
        attempt: 1,
        mode: 'initial',
        version: 2,
        status: 'failed',
        debug: false,
        startedAt: at,
        finishedAt: ended,
      },
    ],
    shownAttempt: 1,
    graph,
    nodes: [
      runNode('trigger', 'succeeded'),
      runNode('node_1', 'succeeded', { branch: 'then' }),
      runNode('node_2', 'succeeded'),
      runNode('node_3', 'failed', {
        error: { code: 'discord_unavailable', message: 'Discord answered 503', retryable: true },
        tries: 4,
        deadLettered: true,
      }),
      runNode('node_4', 'skipped', { skippedBy: 'node_1' }),
    ],
    ...extra,
  }) as RunDetail;
const inspection = (nodeId: string, extra: Partial<NodeInspection> = {}): NodeInspection => ({
  nodeId,
  attempt: 1,
  status: 'succeeded',
  input: null,
  output: null,
  decision: null,
  error: null,
  tries: [],
  deadLettered: false,
  skippedBy: null,
  logs: null,
  startedAt: at,
  finishedAt: ended,
  purgedAt: null,
  ...extra,
});
const summary = (id: string, status: string, errorCode: string | null = null) => ({
  id,
  workflowId: WF,
  version: 2,
  status,
  attempt: 1,
  trigger: { action: 'github.issue_opened', eventKey: id.slice(0, 4) },
  startedAt: at,
  finishedAt: status === 'running' ? null : ended,
  errorCode,
});

// A node is picked with the keyboard: a mouse press reaches d3-zoom, which needs a real window.
async function pick(user: ReturnType<typeof userEvent.setup>, label: string) {
  const [step] = await screen.findAllByLabelText(label);
  step!.focus();
  await user.keyboard('{Enter}');
}

type Fetch = Mock<(request: Request) => Promise<Response>>;
const calls = (fetch: Fetch, method: string, path: string) =>
  fetch.mock.calls.filter(([r]) => r.method === method && new URL(r.url).pathname === path);

describe('runs page', () => {
  // jsdom has no layout: xyflow keeps nodes hidden until it can measure them (see builder.spec).
  beforeAll(() => {
    Object.defineProperties(HTMLElement.prototype, {
      offsetWidth: { configurable: true, get: () => 200 },
      offsetHeight: { configurable: true, get: () => 80 },
    });
    globalThis.ResizeObserver = class {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe(target: Element) {
        queueMicrotask(() =>
          this.callback([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver),
        );
      }
      unobserve() {}
      disconnect() {}
    };
    // Edge labels measure their text; jsdom has no SVG layout.
    (SVGElement.prototype as unknown as { getBBox: () => DOMRect }).getBBox = () =>
      ({ x: 0, y: 0, width: 40, height: 12 }) as DOMRect;
    globalThis.DOMMatrixReadOnly ??= class {
      m22 = 1;
      constructor(transform?: string) {
        const scale = /scale\(([\d.]+)\)/.exec(transform ?? '')?.[1];
        this.m22 = scale ? Number(scale) : 1;
      }
    } as unknown as typeof DOMMatrixReadOnly;
  });

  function openRuns({
    backend = {},
    locale = 'en' as const,
    run = detail(),
    path = `/workflows/${WF}/runs`,
  }: { backend?: object; locale?: 'en' | 'fr'; run?: RunDetail; path?: string } = {}) {
    return renderApp({
      path,
      locale,
      width: 1400,
      backend: {
        ...signedIn,
        'GET /api/about.json': () => json(200, about),
        [`GET /api/workflows/${WF}`]: () =>
          json(200, {
            id: WF,
            name: 'Issue triage',
            status: 'valid',
            enabled: true,
            version: 3,
            updatedAt: at,
            createdAt: at,
            graph,
            layout: {},
            errors: [],
          }),
        [`GET /api/workflows/${WF}/runs`]: () =>
          json(200, {
            items: [summary(RUN, run.status, run.errorCode), summary(OLD, 'succeeded')],
            nextCursor: null,
          }),
        [`GET /api/runs/${RUN}`]: () => json(200, run),
        [`GET /api/runs/${RUN}/nodes/node_1`]: () =>
          json(
            200,
            inspection('node_1', {
              decision: {
                join: 'OR',
                rules: [
                  {
                    key: 'trigger.title',
                    operator: 'contains',
                    value: 'bug',
                    actual: 'Crash (bug)',
                    matched: true,
                  },
                ],
                branch: 'then',
              },
            }),
          ),
        [`GET /api/runs/${RUN}/nodes/node_3`]: () =>
          json(
            200,
            inspection('node_3', {
              status: 'failed',
              input: {
                value: { text: '<img src=x onerror="alert(1)">' },
                truncated: false,
                sizeBytes: 40,
              },
              error: {
                code: 'discord_unavailable',
                message: 'Discord answered 503',
                retryable: true,
              },
              deadLettered: true,
              tries: [1, 2, 3, 4].map((number) => ({
                number,
                startedAt: at,
                durationMs: 120,
                errorCode: 'discord_unavailable',
                delayMs: number < 4 ? [1000, 5000, 25000][number - 1]! : null,
              })),
            }),
          ),
        [`GET /api/runs/${RUN}/nodes/trigger`]: () =>
          json(200, inspection('trigger', { output: null, purgedAt: '2026-12-30T10:00:00.000Z' })),
        ...backend,
      },
    });
  }

  it('opens the newest run and shows every node with its status in words', async () => {
    await openRuns();
    expect(await screen.findByRole('heading', { name: 'Issue triage' })).toBeVisible();
    const list = screen.getByRole('region', { name: 'Runs' });
    await waitFor(() =>
      expect(within(list).getAllByRole('button', { current: true })).toHaveLength(1),
    );
    for (const [name, status] of [
      ['Issue opened (GitHub)', 'Succeeded'],
      ['Condition', 'Succeeded'],
      ['Add a label (GitHub)', 'Succeeded'],
      ['Send a message (Discord)', 'Failed'],
      ['Send a message (Discord)', 'Skipped'],
    ])
      expect(await screen.findAllByLabelText(`${name}, ${status}`)).not.toHaveLength(0);
    expect(screen.getByText('Tried 4 times · discord_unavailable')).toBeVisible();
    expect(screen.getByText('Branch then taken')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Runs', current: 'page' })).toBeVisible();
  });

  it('inspects a failed node: its error, every try, and its input as plain text', async () => {
    const user = userEvent.setup();
    await openRuns();
    await pick(user, 'Send a message (Discord), Failed');
    const panel = await screen.findByRole('complementary', {
      name: 'Details of Send a message (Discord)',
    });
    expect(
      await within(panel).findByRole('tab', { name: 'Error & tries', selected: true }),
    ).toBeVisible();
    expect(within(panel).getByText('discord_unavailable', { selector: 'code' })).toBeVisible();
    expect(within(panel).getByText('Gave up after 4 tries.')).toBeVisible();
    const rows = within(within(panel).getByRole('table', { name: 'Tries' })).getAllByRole('row');
    expect(rows).toHaveLength(5);
    expect(rows[1]).toHaveTextContent(/after 1 s/);

    await user.click(within(panel).getByRole('tab', { name: 'Input' }));
    // Third-party data is text: the markup shows as written and never becomes an element.
    expect(within(panel).getByText(/<img src=x onerror/)).toBeVisible();
    expect(panel.querySelector('img')).toBeNull();
  });

  it('shows a condition with each rule, its actual value and the branch taken', async () => {
    const user = userEvent.setup();
    await openRuns();
    await pick(user, 'Condition, Succeeded');
    const panel = await screen.findByRole('complementary', { name: 'Details of Condition' });
    const table = await within(panel).findByRole('table', { name: 'Rules of the condition' });
    expect(within(table).getByText('"Crash (bug)"')).toBeVisible();
    expect(within(table).getByText('Matched')).toBeVisible();
    expect(within(panel).getByText('Any rule (OR): branch then taken.')).toBeVisible();
  });

  it('says when a payload was purged instead of showing it empty', async () => {
    const user = userEvent.setup();
    await openRuns();
    await pick(user, 'Issue opened (GitHub), Succeeded');
    const panel = await screen.findByRole('complementary', {
      name: 'Details of Issue opened (GitHub)',
    });
    expect(await within(panel).findByText(/^Purged on /)).toBeVisible();
  });

  it('re-runs the failed part by default, and warns before re-running all', async () => {
    const user = userEvent.setup();
    const { fetch } = await openRuns({
      backend: { [`POST /api/runs/${RUN}/rerun`]: () => json(202, { runId: RUN, attempt: 2 }) },
    });
    await user.click(await screen.findByRole('button', { name: 'Re-run…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Re-run this run' });
    expect(within(dialog).getByRole('radio', { name: /Re-run failed/ })).toBeChecked();
    expect(within(dialog).getByText(/Resumes at “Send a message \(Discord\)”/)).toBeVisible();
    expect(within(dialog).queryByRole('note')).toBeNull();

    await user.click(within(dialog).getByRole('radio', { name: /Re-run all/ }));
    expect(within(dialog).getByRole('note')).toHaveTextContent(/repeats every side effect/);
    await user.click(within(dialog).getByRole('checkbox', { name: /current version \(3\)/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: 'Record debug logs' }));
    await user.click(within(dialog).getByRole('button', { name: 'Re-run all' }));

    await waitFor(() =>
      expect(calls(fetch as Fetch, 'POST', `/api/runs/${RUN}/rerun`)).toHaveLength(1),
    );
    const request = calls(fetch as Fetch, 'POST', `/api/runs/${RUN}/rerun`)[0]![0];
    expect(await request.clone().json()).toEqual({
      mode: 'all',
      useCurrentVersion: true,
      debug: true,
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps a refused re-run in the dialog and says why', async () => {
    const user = userEvent.setup();
    await openRuns({
      backend: { [`POST /api/runs/${RUN}/rerun`]: () => problem(409, 'run_payload_unavailable') },
    });
    await user.click(await screen.findByRole('button', { name: 'Re-run…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Re-run this run' });
    await user.click(within(dialog).getByRole('button', { name: 'Re-run failed' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/cannot be replayed/);
  });

  const running = () =>
    detail({
      status: 'running',
      finishedAt: null,
      errorCode: null,
      nodes: detail().nodes.map((n) => (n.nodeId === 'node_3' ? runNode('node_3', 'running') : n)),
    });

  it('says where a running run is, reads it again until it ends, and offers no re-run meanwhile', async () => {
    let reads = 0;
    const { fetch } = await openRuns({
      run: running(),
      backend: {
        [`GET /api/runs/${RUN}`]: () => (++reads < 2 ? json(200, running()) : json(200, detail())),
      },
    });
    expect(await screen.findByText('Step 4 of 4: Send a message (Discord)')).toBeVisible();
    expect(screen.getByRole('progressbar', { name: 'Steps done' })).toHaveAttribute(
      'aria-valuenow',
      '3',
    );
    expect(screen.getByText(/^for \d/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Re-run…' })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Re-run…' })).toBeEnabled(), {
      timeout: 4_000,
    });
    expect(screen.queryByText(/^Step \d/)).toBeNull();
    expect(calls(fetch as Fetch, 'GET', `/api/runs/${RUN}`).length).toBeGreaterThanOrEqual(2);
  });

  it('shows a run that starts while the newest one is open', { timeout: 15_000 }, async () => {
    let lists = 0;
    await openRuns({
      run: running(),
      backend: {
        [`GET /api/workflows/${WF}/runs`]: () =>
          json(200, {
            items:
              ++lists < 2
                ? [summary(OLD, 'succeeded')]
                : [summary(RUN, 'running'), summary(OLD, 'succeeded')],
            nextCursor: null,
          }),
        [`GET /api/runs/${OLD}`]: () => json(200, detail({ id: OLD, status: 'succeeded' })),
      },
    });
    const list = await screen.findByRole('region', { name: 'Runs' });
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(1));
    await waitFor(
      () =>
        expect(within(list).getByRole('button', { current: true })).toHaveTextContent('Running'),
      { timeout: 8_000 },
    );
    expect(await screen.findByText('Step 4 of 4: Send a message (Discord)')).toBeVisible();
  });

  describe('in the Builder', () => {
    const openBuilder = (latest: () => Response) =>
      openRuns({
        path: `/workflows/${WF}`,
        run: running(),
        backend: {
          'GET /api/connections': () => json(200, { connections: [] }),
          [`GET /api/workflows/${WF}/runs`]: latest,
        },
      });

    it('lights up the steps of a run going on, with where it is and a link to it', async () => {
      await openBuilder(() => json(200, { items: [summary(RUN, 'running')], nextCursor: null }));
      const bar = await screen.findByRole('region', { name: 'Run in progress' });
      expect(await within(bar).findByText('Step 4 of 4: Send a message (Discord)')).toBeVisible();
      expect(within(bar).getByRole('link', { name: 'View run' })).toHaveAttribute(
        'href',
        `/workflows/${WF}/runs?run=${RUN}`,
      );
      expect(await screen.findAllByLabelText('Send a message (Discord), Running')).not.toHaveLength(
        0,
      );
      expect(screen.getAllByLabelText('Add a label (GitHub), Succeeded')).not.toHaveLength(0);
    });

    it('says nothing of a run that was over before it opened', async () => {
      const latest = vi.fn(() =>
        json(200, { items: [summary(RUN, 'failed', 'discord_unavailable')], nextCursor: null }),
      );
      await openBuilder(latest);
      await waitFor(() => expect(latest).toHaveBeenCalled());
      expect(await screen.findByRole('textbox', { name: 'Workflow name' })).toBeVisible();
      expect(screen.queryByRole('region', { name: 'Run in progress' })).toBeNull();
    });
  });

  it('speaks French', async () => {
    await openRuns({ locale: 'fr' });
    expect(await screen.findByRole('link', { name: 'Exécutions', current: 'page' })).toBeVisible();
    // xyflow shows a node once it is measured.
    const tries = await screen.findByText('4 essais · discord_unavailable');
    await waitFor(() => expect(tries).toBeVisible());
    expect(screen.getByRole('button', { name: 'Relancer…' })).toBeVisible();
  });

  it('has no axe violations', async () => {
    const user = userEvent.setup();
    const { container } = await openRuns();
    await pick(user, 'Send a message (Discord), Failed');
    await screen.findByRole('tab', { name: 'Error & tries' });
    expect(await axe(container)).toHaveNoViolations();
  });
});
