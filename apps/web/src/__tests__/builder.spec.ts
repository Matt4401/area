import { aboutJson, type WorkflowGraph } from '@area/contracts';
import { screen, waitFor, within } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import { createPinia, setActivePinia } from 'pinia';
import { beforeAll, beforeEach, describe, expect, it, type Mock } from 'vitest';
import { axe } from 'vitest-axe';
import { useBuilderStore } from '../stores/builder';
import { json, problem, renderApp, signedIn, stubBackend } from './render-app';

const ID = '7d3b1c5e-2f4a-4b6c-9d8e-0a1b2c3d4e5f';
const node = (id: string, label: string) => ({
  id,
  label: { en: label },
  description: { en: label },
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
  ],
});

const graph: WorkflowGraph = {
  nodes: {
    trigger: { kind: 'trigger', ref: 'github.issue_opened', params: {}, next: 'node_1' },
    node_1: { kind: 'reaction', ref: 'github.add_label', params: {}, next: null },
  },
  nextNodeId: 2,
};
const workflow = (extra: object = {}) => ({
  id: ID,
  name: 'Issue triage',
  status: 'valid',
  enabled: false,
  version: 3,
  updatedAt: '2026-12-14T08:00:00Z',
  createdAt: '2026-12-14T08:00:00Z',
  graph,
  errors: [],
  ...extra,
});

type Fetch = Mock<(request: Request) => Promise<Response>>;
const bodies = async (fetch: Fetch, method: string) =>
  Promise.all(
    fetch.mock.calls
      .filter(([r]) => r.method === method)
      .map(([r]) => r.clone().json() as Promise<Record<string, unknown>>),
  );

describe('builder page', () => {
  // jsdom has no layout: xyflow keeps nodes hidden until it can measure them.
  beforeAll(() => {
    Object.defineProperties(HTMLElement.prototype, {
      offsetWidth: { configurable: true, get: () => 200 },
      offsetHeight: { configurable: true, get: () => 80 },
    });
    // Measuring happens in ResizeObserver callbacks: report each element once.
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
    globalThis.DOMMatrixReadOnly ??= class {
      m22 = 1;
      constructor(transform?: string) {
        const scale = /scale\(([\d.]+)\)/.exec(transform ?? '')?.[1];
        this.m22 = scale ? Number(scale) : 1;
      }
    } as unknown as typeof DOMMatrixReadOnly;
  });

  async function openBuilder(backend: object = {}) {
    const view = await renderApp({
      path: `/workflows/${ID}`,
      backend: {
        ...signedIn,
        'GET /api/about.json': () => json(200, about),
        [`GET /api/workflows/${ID}`]: () => json(200, workflow()),
        [`PUT /api/workflows/${ID}`]: async (r: Request) =>
          json(200, workflow({ ...((await r.clone().json()) as object), version: 4 })),
        ...backend,
      },
    });
    useBuilderStore(view.pinia).saveDelay = 0;
    return view;
  }

  it('draws the workflow and inserts a step through the canvas, then saves it', async () => {
    const user = userEvent.setup();
    const { fetch } = await openBuilder();
    const name = await screen.findByRole('textbox', { name: 'Workflow name' });
    await waitFor(() => expect(name).toHaveValue('Issue triage'));
    await user.click(
      await screen.findByRole('button', { name: 'Add a step after Add a label (GitHub)' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Add a step' });
    await user.click(within(dialog).getByRole('button', { name: 'Add a condition' }));

    await waitFor(async () => expect(await bodies(fetch, 'PUT')).toHaveLength(1));
    const [put] = await bodies(fetch, 'PUT');
    expect(put).toMatchObject({ name: 'Issue triage', version: 3 });
    expect((put!.graph as WorkflowGraph).nodes.node_1).toMatchObject({ next: 'node_2' });
    expect(await screen.findByText('Saved')).toBeVisible();
  });

  it('refuses a second condition and says why', async () => {
    const user = userEvent.setup();
    const withCondition: WorkflowGraph = {
      nodes: {
        ...graph.nodes,
        node_1: { kind: 'reaction', ref: 'github.add_label', params: {}, next: 'node_2' },
        node_2: {
          kind: 'condition',
          ref: null,
          params: { join: 'AND', rules: [] },
          then: null,
          else: null,
        },
      },
      nextNodeId: 3,
    };
    await openBuilder({
      [`GET /api/workflows/${ID}`]: () => json(200, workflow({ graph: withCondition })),
    });
    await user.click(
      await screen.findByRole('button', { name: 'Add a step in the then branch of Condition' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Add a step' });
    // The chooser does not even offer it.
    expect(within(dialog).queryByRole('button', { name: 'Add a condition' })).toBeNull();
  });

  it('shows a server error count on its node', async () => {
    await openBuilder({
      [`GET /api/workflows/${ID}`]: () =>
        json(
          200,
          workflow({
            status: 'draft',
            errors: [{ code: 'missing_param', nodeId: 'node_1', param: 'label', message: 'x' }],
          }),
        ),
    });
    await waitFor(() => expect(screen.getByText('1 problem')).toBeVisible());
    expect(
      await axe(document.body, { rules: { 'color-contrast': { enabled: false } } }),
    ).toHaveNoViolations();
    expect(screen.getByText('Draft · 1 problem')).toBeVisible();
  });
});

describe('builder store', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('pauses on a 409 and keeps the user choice', async () => {
    let version = 5;
    const fetch = stubBackend({
      [`GET /api/workflows/${ID}`]: () => json(200, workflow({ version })),
      [`PUT /api/workflows/${ID}`]: async (r) => {
        const body = (await r.clone().json()) as { version: number };
        return body.version === version
          ? json(200, workflow({ version: ++version }))
          : problem(409, 'workflow_stale');
      },
    });
    const store = useBuilderStore();
    store.saveDelay = 0;
    await store.open(ID, 'x');
    version = 6; // someone saved elsewhere
    store.rename('Renamed');
    await waitFor(() => expect(store.state).toBe('conflict'));
    expect(store.editable).toBe(false);
    expect(store.edit({ graph })).toBe(false);

    await store.resolveConflict('mine');
    await waitFor(() => expect(store.state).toBe('saved'));
    const puts = await bodies(fetch, 'PUT');
    expect(puts.at(-1)).toMatchObject({ name: 'Renamed', version: 6 });
  });

  it('keeps the running version when an enabled workflow refuses a change', async () => {
    stubBackend({
      [`GET /api/workflows/${ID}`]: () => json(200, workflow({ enabled: true })),
      [`PUT /api/workflows/${ID}`]: () =>
        json(422, {
          type: 'about:blank',
          title: 'Unprocessable Content',
          status: 422,
          code: 'workflow_invalid',
          workflowErrors: [{ code: 'missing_trigger', message: 'x' }],
        }),
    });
    const store = useBuilderStore();
    store.saveDelay = 0;
    await store.open(ID, 'x');
    store.rename('Broken');
    await waitFor(() => expect(store.state).toBe('rejected'));
    expect(store.errors).toEqual([{ code: 'missing_trigger', message: 'x' }]);
    expect(store.enabled).toBe(true);
  });

  it('creates a new workflow on its first edit, and keeps edits made during a save', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const fetch = stubBackend({
      'POST /api/workflows': async (r) => {
        await gate;
        return json(201, workflow({ ...((await r.clone().json()) as object), version: 1 }));
      },
      [`PUT /api/workflows/${ID}`]: async (r) =>
        json(200, workflow({ ...((await r.clone().json()) as object), version: 2 })),
    });
    const store = useBuilderStore();
    store.saveDelay = 0;
    await store.open(undefined, 'Untitled workflow');
    store.rename('First');
    await waitFor(() => expect(store.state).toBe('saving'));
    store.rename('Second');
    release();
    await waitFor(async () => expect(await bodies(fetch, 'PUT')).toHaveLength(1));
    await waitFor(() => expect(store.state).toBe('saved'));
    expect(store.id).toBe(ID);
    expect(store.name).toBe('Second');
    expect((await bodies(fetch, 'PUT'))[0]).toMatchObject({ name: 'Second', version: 1 });
  });
});
