import { aboutJson, validateStructure, type WorkflowGraph } from '@area/contracts';
import { screen, waitFor, within } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import { createPinia, setActivePinia } from 'pinia';
import { beforeAll, beforeEach, describe, expect, it, type Mock } from 'vitest';
import { axe } from 'vitest-axe';
import { useBuilderStore } from '../stores/builder';
import { json, problem, renderApp, signedIn, stubBackend } from './render-app';

const ID = '7d3b1c5e-2f4a-4b6c-9d8e-0a1b2c3d4e5f';
const node = (id: string, label: string, params: object[] = [], outputs: object[] = []) => ({
  id,
  label: { en: label },
  description: { en: `${label}, described.` },
  params,
  outputs,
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
      actions: [
        node(
          'github.issue_opened',
          'Issue opened',
          [],
          [
            { key: 'title', type: 'string', label: { en: 'Title' } },
            { key: 'labels', type: 'string', label: { en: 'Labels' } },
            { key: 'comments', type: 'number', label: { en: 'Comments' } },
          ],
        ),
      ],
      reactions: [
        node('github.add_label', 'Add a label', [
          { key: 'label', type: 'string', label: { en: 'Label' } },
        ]),
      ],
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
      auth: { type: 'oauth2', scopes: ['bot'] },
      actions: [],
      reactions: [
        node('discord.send_message', 'Send a message', [
          { key: 'server', type: 'select', source: 'dynamic', label: { en: 'Server' } },
          {
            key: 'channel',
            type: 'select',
            source: 'dynamic',
            dependsOn: ['server'],
            label: { en: 'Channel' },
          },
          { key: 'message', type: 'text', label: { en: 'Message' } },
          { key: 'everyone', type: 'boolean', label: { en: 'Mention everyone' } },
          {
            key: 'deleteAfter',
            type: 'duration',
            label: { en: 'Delete after' },
            required: false,
            max: 86400,
          },
        ]),
      ],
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
        'POST /api/catalog/nodes/discord.send_message/params/server/options': () =>
          problem(409, 'not_connected'),
        'POST /api/catalog/nodes/discord.send_message/params/channel/options': () =>
          problem(409, 'not_connected'),
        'GET /api/connections': () =>
          json(200, {
            connections: [{ service: 'discord', status: 'not_connected', connectable: true }],
          }),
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
    await user.click(within(dialog).getByRole('button', { name: /^Add a condition/ }));

    await waitFor(async () => expect(await bodies(fetch, 'PUT')).toHaveLength(1));
    const [put] = await bodies(fetch, 'PUT');
    expect(put).toMatchObject({ name: 'Issue triage', version: 3 });
    expect((put!.graph as WorkflowGraph).nodes.node_1).toMatchObject({ next: 'node_2' });
    expect(await screen.findByText('Saved')).toBeVisible();
  });

  it('draws the steps again when the same workflow is reopened (#365)', async () => {
    const { router, fetch } = await openBuilder();
    const add = { name: 'Add a step after Add a label (GitHub)' };
    expect(await screen.findByRole('button', add)).toBeVisible();

    await router.push('/workflows');
    await waitFor(() => expect(screen.queryByRole('button', add)).toBeNull());
    await router.push(`/workflows/${ID}`);

    expect(await screen.findByRole('button', add)).toBeVisible();
    const reads = fetch.mock.calls.filter(([r]) => r.method === 'GET' && r.url.endsWith(ID));
    expect(reads).toHaveLength(2);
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
    expect(within(dialog).queryByRole('button', { name: /^Add a condition/ })).toBeNull();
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
  const lastGraph = async (fetch: Fetch) =>
    (await bodies(fetch, 'PUT')).at(-1)!.graph as WorkflowGraph;

  it('picks a REAction by search, opens its form and saves what is typed', async () => {
    const user = userEvent.setup();
    const { fetch } = await openBuilder();
    await user.click(
      await screen.findByRole('button', { name: 'Add a step after Add a label (GitHub)' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Add a step' });
    const search = within(dialog).getByRole('searchbox', { name: 'Search Actions and services' });
    await waitFor(() => expect(search).toHaveFocus());
    await user.type(search, 'méss');
    // Only the matching node is left, with why it will not run yet.
    expect(within(dialog).queryByRole('button', { name: 'Add a label' })).toBeNull();
    expect(within(dialog).getByText('· Not connected')).toBeVisible();
    expect(within(dialog).getByRole('link', { name: 'Connect Discord' })).toHaveAttribute(
      'href',
      '/services',
    );
    await user.keyboard('{ArrowDown}');
    // Named by all its text (WCAG 2.5.3): the label, then the description.
    const choice = within(dialog).getByRole('button', {
      name: 'Send a message Send a message, described.',
    });
    expect(choice).toHaveFocus();
    await user.keyboard('{Enter}');

    const panel = await screen.findByRole('complementary', { name: 'Send a message' });
    expect(within(panel).getByRole('heading', { name: 'Send a message' })).toHaveFocus();
    expect(within(panel).getByRole('switch', { name: 'Mention everyone' })).not.toBeChecked();
    // Discord is not connected: no list, the value is typed, and the panel says how to get one.
    const server = await within(panel).findByRole('textbox', { name: 'Server' });
    expect(server).toHaveAccessibleDescription(
      'Connect Discord to choose from a list. Until then, type the value.',
    );
    expect(within(panel).getAllByRole('link', { name: 'Connect Discord' })[0]).toHaveAttribute(
      'href',
      '/services',
    );
    expect(
      within(panel).getByText('Fill in Server first: the choices depend on it.'),
    ).toBeVisible();
    await user.type(server, 'g1');
    const channel = await within(panel).findByRole('textbox', { name: 'Channel' });
    await user.type(channel, '1123');
    await user.type(within(panel).getByRole('textbox', { name: 'Message' }), 'Hi');
    await user.type(within(panel).getByRole('spinbutton', { name: 'Amount' }), '5');
    expect(within(panel).getByText('At most 1 day.')).toBeVisible();

    await waitFor(async () =>
      expect((await lastGraph(fetch)).nodes.node_2).toEqual({
        kind: 'reaction',
        ref: 'discord.send_message',
        params: {
          server: 'g1',
          channel: '1123',
          message: 'Hi',
          everyone: false,
          deleteAfter: 300,
        },
        next: null,
      }),
    );
    expect((await lastGraph(fetch)).nodes.node_1).toMatchObject({ next: 'node_2' });
    expect(
      await axe(document.body, { rules: { 'color-contrast': { enabled: false } } }),
    ).toHaveNoViolations();
  });

  it('lists the choices of a dynamic select from the account, with what it depends on', async () => {
    const user = userEvent.setup();
    const sendMessage = {
      kind: 'reaction',
      ref: 'discord.send_message',
      params: { everyone: false, channel: 'old' },
      next: null,
    };
    let down = false;
    const { fetch } = await openBuilder({
      [`GET /api/workflows/${ID}`]: () =>
        json(
          200,
          workflow({ graph: { ...graph, nodes: { ...graph.nodes, node_1: sendMessage } } }),
        ),
      'POST /api/catalog/nodes/discord.send_message/params/server/options': () => {
        // Fails once, then answers.
        down = !down;
        return down
          ? problem(503, 'service_unavailable')
          : json(200, { options: [{ value: 'g1', label: 'AREA HQ' }] });
      },
      'POST /api/catalog/nodes/discord.send_message/params/channel/options': async (r: Request) => {
        const { values } = (await r.clone().json()) as { values: Record<string, string> };
        return json(200, {
          options: values.server === 'g1' ? [{ value: 'c1', label: '#general' }] : [],
        });
      },
    });
    await screen.findByText('Send a message');
    document.querySelector<HTMLElement>('[data-id="node_1"]')!.focus();
    await user.keyboard('{Enter}');
    const panel = await screen.findByRole('complementary', { name: 'Send a message' });

    // The first try fails: the value can be typed, or the list asked again.
    await within(panel).findByText('The choices could not be loaded. You can type the value.');
    await user.click(within(panel).getByRole('button', { name: 'Load the choices again' }));
    const server = await within(panel).findByRole('combobox', { name: /^Server/ });
    // Channel waits for a server, and keeps its saved value visible.
    expect(within(panel).getByRole('combobox', { name: /^Channel/ })).toBeDisabled();

    server.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('option', { name: 'AREA HQ' })).toHaveFocus());
    await user.keyboard('{Enter}');
    const channel = await within(panel).findByRole('combobox', { name: /^Channel/ });
    await waitFor(() => expect(channel).toBeEnabled());
    channel.focus();
    await user.keyboard('{Enter}');
    // The saved value is still offered, named for what it is; the account's choices come first.
    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'old (no longer in your account)' })).toHaveFocus(),
    );
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('option', { name: '#general' })).toHaveFocus();
    await user.keyboard('{Enter}');

    await waitFor(async () =>
      expect((await lastGraph(fetch)).nodes.node_1).toMatchObject({
        params: { server: 'g1', channel: 'c1' },
      }),
    );
  });

  it('offers to widen what AREA can access, then reloads the choices', async () => {
    const user = userEvent.setup();
    const installUrl = 'https://provider.example/apps/area/installations/new';
    const sendMessage = { kind: 'reaction', ref: 'discord.send_message', params: {}, next: null };
    let options: { value: string; label: string }[] = [];
    await openBuilder({
      [`GET /api/workflows/${ID}`]: () =>
        json(
          200,
          workflow({ graph: { ...graph, nodes: { ...graph.nodes, node_1: sendMessage } } }),
        ),
      'GET /api/connections': () =>
        json(200, {
          connections: [{ service: 'discord', status: 'connected', connectable: true, installUrl }],
        }),
      'POST /api/catalog/nodes/discord.send_message/params/server/options': () =>
        json(200, { options }),
    });
    await screen.findByText('Send a message');
    document.querySelector<HTMLElement>('[data-id="node_1"]')!.focus();
    await user.keyboard('{Enter}');
    const panel = await screen.findByRole('complementary', { name: 'Send a message' });
    await within(panel).findByText(/Nothing to choose from in your Discord account/);
    const link = await within(panel).findByRole('link', {
      name: 'Not in the list? Choose what AREA can access on Discord (new tab)',
    });
    expect(link).toHaveAttribute('href', installUrl);
    expect(link).toHaveAttribute('target', '_blank');

    options = [{ value: 'g1', label: 'AREA HQ' }];
    await user.click(within(panel).getByRole('button', { name: 'Load the choices again' }));
    await waitFor(() => expect(within(panel).queryByText(/Nothing to choose from/)).toBeNull());
  });

  async function openLabel(label: string) {
    const user = userEvent.setup();
    const withLabel: WorkflowGraph = {
      ...graph,
      nodes: {
        ...graph.nodes,
        node_1: { kind: 'reaction', ref: 'github.add_label', params: { label }, next: null },
      },
    };
    const view = await openBuilder({
      [`GET /api/workflows/${ID}`]: () => json(200, workflow({ graph: withLabel })),
    });
    await screen.findByText('Add a label');
    document.querySelector<HTMLElement>('[data-id="node_1"]')!.focus();
    await user.keyboard('{Enter}');
    const panel = await screen.findByRole('complementary', { name: 'Add a label' });
    return { ...view, user, panel };
  }

  it('inserts data from an earlier step as a chip, and removes it', async () => {
    const { user, panel, fetch } = await openLabel('Bug: ');
    await user.click(within(panel).getByRole('button', { name: 'Insert data in Label' }));
    const dialog = await screen.findByRole('dialog', { name: 'Insert data' });
    const title = within(dialog).getByRole('button', { name: 'Title' });
    expect(title).toHaveAccessibleDescription('Trigger');
    await user.click(title);

    const field = within(panel).getByRole('textbox', { name: 'Label' });
    expect(field).toHaveValue('Bug: {{ trigger.title }}');
    const used = within(panel).getByRole('list', { name: 'Data used in Label' });
    expect(within(used).getByText('Trigger › Title')).toBeVisible();
    await waitFor(async () =>
      expect((await lastGraph(fetch)).nodes.node_1).toMatchObject({
        params: { label: 'Bug: {{ trigger.title }}' },
      }),
    );

    // Typing {{ opens the same list; the {{ becomes the reference.
    await user.type(field, ' {{{{');
    const again = await screen.findByRole('dialog', { name: 'Insert data' });
    await user.click(within(again).getByRole('button', { name: 'Title' }));
    expect(field).toHaveValue('Bug: {{ trigger.title }} {{ trigger.title }}');

    await user.click(within(panel).getAllByRole('button', { name: 'Remove Trigger › Title' })[0]!);
    expect(field).toHaveValue('Bug:  {{ trigger.title }}');
    expect(
      await axe(document.body, { rules: { 'color-contrast': { enabled: false } } }),
    ).toHaveNoViolations();
  });

  it('shows markup in a parameter and in a reference as plain text (ADR-0003 XSS check)', async () => {
    const payload = '<img src=x onerror=alert(1)>';
    const { panel } = await openLabel(`${payload} {{ ${payload}.x }} {{ trigger.title }}`);
    expect(within(panel).getByRole('textbox', { name: 'Label' })).toHaveValue(
      `${payload} {{ ${payload}.x }} {{ trigger.title }}`,
    );
    const used = within(panel).getByRole('list', { name: 'Data used in Label' });
    expect(within(used).getByText(`Broken: {{ ${payload}.x }}`)).toBeVisible();
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });

  it('reloads saved references as chips and marks the ones that point nowhere', async () => {
    const { panel } = await openLabel('{{ trigger.title }} {{ node_9.title }} \\{{ literal }}');
    const used = within(panel).getByRole('list', { name: 'Data used in Label' });
    expect(
      within(used)
        .getAllByRole('listitem')
        .map((li) => li.textContent?.trim()),
    ).toEqual(['Trigger › Title', 'Broken: {{ node_9.title }}']);
  });

  async function openCondition(rules: object[] = [], join = 'AND') {
    const user = userEvent.setup();
    const withCondition: WorkflowGraph = {
      nodes: {
        trigger: { ...graph.nodes.trigger!, next: 'node_1' } as WorkflowGraph['nodes'][string],
        node_1: {
          kind: 'condition',
          ref: null,
          params: { join, rules } as never,
          then: null,
          else: null,
        },
      },
      nextNodeId: 2,
    };
    const view = await openBuilder({
      [`GET /api/workflows/${ID}`]: () => json(200, workflow({ graph: withCondition })),
    });
    await screen.findByText('Issue opened');
    document.querySelector<HTMLElement>('[data-id="node_1"]')!.focus();
    await user.keyboard('{Enter}');
    const panel = await screen.findByRole('complementary', { name: 'Condition' });
    return { ...view, user, panel };
  }
  /** Opens a select from the keyboard, moves `steps` options and picks. */
  async function choose(
    user: ReturnType<typeof userEvent.setup>,
    select: HTMLElement,
    keys: string,
  ) {
    select.focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('listbox');
    await user.keyboard(`${keys}{Enter}`);
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  }

  it('builds the demo condition with the keyboard and saves it as ADR-0022 writes it', async () => {
    const { user, panel, fetch } = await openCondition();
    const add = within(panel).getByRole('button', { name: 'Add a rule' });

    await user.click(add);
    let rule = await within(panel).findByRole('group', { name: 'Rule 1' });
    expect(within(rule).getByRole('combobox', { name: 'Data' })).toHaveTextContent(
      'Trigger › Title',
    );
    // A text offers text tests; "contains" comes first, "is" was the default.
    await choose(user, within(rule).getByRole('combobox', { name: 'Test' }), '{ArrowUp}');
    await user.type(within(rule).getByRole('textbox', { name: 'Value' }), 'bug');

    await user.click(add);
    rule = await within(panel).findByRole('group', { name: 'Rule 2' });
    await choose(user, within(rule).getByRole('combobox', { name: 'Data' }), '{ArrowDown}');
    await choose(user, within(rule).getByRole('combobox', { name: 'Test' }), '{ArrowUp}');
    await user.type(within(rule).getByRole('textbox', { name: 'Value' }), 'bug');
    await choose(
      user,
      within(panel).getByRole('combobox', { name: 'Continue on then when' }),
      '{ArrowDown}',
    );

    await waitFor(async () =>
      expect((await lastGraph(fetch)).nodes.node_1!.params).toEqual({
        join: 'OR',
        rules: [
          { key: 'trigger.title', operator: 'contains', value: 'bug' },
          { key: 'trigger.labels', operator: 'contains', value: 'bug' },
        ],
      }),
    );
    // The card says it in words.
    expect(
      screen.getByText('Trigger › Title contains “bug”, or Trigger › Labels contains “bug”'),
    ).toBeVisible();
    expect(
      await axe(document.body, { rules: { 'color-contrast': { enabled: false } } }),
    ).toHaveNoViolations();
  });

  it('refuses a rule on data that does not exist or with a value of the wrong type', async () => {
    const { user, panel, fetch } = await openCondition([
      { key: 'trigger.missing', operator: 'eq', value: 'x' },
      { key: 'trigger.comments', operator: 'gt', value: 'five' },
    ]);
    const first = within(panel).getByRole('group', { name: 'Rule 1' });
    expect(
      within(first).getByText('This data is no longer available. Choose other data.'),
    ).toBeVisible();
    const second = within(panel).getByRole('group', { name: 'Rule 2' });
    const value = within(second).getByRole('spinbutton', { name: 'Value' });
    expect(value).toHaveAccessibleDescription('Enter a number.');
    // A number test offers number comparisons only.
    within(second).getByRole('combobox', { name: 'Test' }).focus();
    await user.keyboard('{Enter}');
    const tests = (await screen.findAllByRole('option')).map((o) => o.textContent?.trim());
    expect(tests).toEqual([
      'is',
      'is not',
      'is greater than',
      'is at least',
      'is less than',
      'is at most',
      'is null',
      'is not null',
    ]);
    await user.keyboard('{Escape}');
    await user.clear(value);
    await user.type(value, '5');
    expect(value).toBeValid();
    await waitFor(async () =>
      expect((await lastGraph(fetch)).nodes.node_1!.params).toMatchObject({
        rules: [{}, { key: 'trigger.comments', operator: 'gt', value: 5 }],
      }),
    );
  });

  const focusStep = (id: string) =>
    waitFor(() => {
      const step = document.querySelector<HTMLElement>(`.vue-flow__node[data-id="${id}"]`);
      expect(step).not.toBeNull();
      step!.focus();
      expect(step).toHaveFocus();
    });

  it('builds a trigger, 4 reactions and a two-branch condition with the keyboard only', async () => {
    const user = userEvent.setup();
    const { fetch } = await openBuilder({
      [`GET /api/workflows/${ID}`]: () =>
        json(200, workflow({ status: 'draft', graph: { nodes: {}, nextNodeId: 1 } })),
    });
    /** Picks the first result of a search in the picker, then leaves the panel with Escape. */
    const pickFirst = async (search: string) => {
      const dialog = await screen.findByRole('dialog');
      await waitFor(() => expect(within(dialog).getByRole('searchbox')).toHaveFocus());
      await user.keyboard(`${search}{Enter}`);
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      const panel = await screen.findByRole('complementary');
      await waitFor(() => expect(within(panel).getByRole('heading')).toHaveFocus());
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    };

    (await screen.findByRole('button', { name: /Add a trigger/ })).focus();
    await user.keyboard('{Enter}');
    await pickFirst('issue');
    // Escape put focus back on the trigger: A adds after it.
    await waitFor(() => expect(document.activeElement).toHaveAttribute('data-id', 'trigger'));
    await user.keyboard('a');
    await pickFirst('label'); // node_1
    await user.keyboard('a');
    await pickFirst('condition'); // node_2
    await user.keyboard('a');
    await pickFirst('message'); // node_3, then branch
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toHaveAttribute('data-id', 'node_2');
    await user.keyboard('a');
    await pickFirst('label'); // node_4, else branch
    await user.keyboard('a');
    await pickFirst('message'); // node_5 after node_4
    expect(
      screen.getByText('Send a message (Discord) added after Add a label (GitHub)'),
    ).toBeInTheDocument();

    await waitFor(async () => {
      const saved = await lastGraph(fetch);
      expect(saved.nodes.node_2).toMatchObject({
        kind: 'condition',
        then: 'node_3',
        else: 'node_4',
      });
      expect(saved.nodes.node_4).toMatchObject({ next: 'node_5' });
      expect(Object.values(saved.nodes).filter((n) => n.kind === 'reaction')).toHaveLength(4);
      expect(validateStructure(saved)).toEqual([]);
    });
    expect(
      await axe(document.body, { rules: { 'color-contrast': { enabled: false } } }),
    ).toHaveNoViolations();
  });

  it('links, unlinks and removes from the keyboard, under the same guard as the mouse', async () => {
    const user = userEvent.setup();
    const chain: WorkflowGraph = {
      nodes: {
        trigger: { ...graph.nodes.trigger!, next: 'node_1' } as WorkflowGraph['nodes'][string],
        node_1: { kind: 'reaction', ref: 'github.add_label', params: {}, next: 'node_2' },
        node_2: { kind: 'reaction', ref: 'github.add_label', params: {}, next: null },
      },
      nextNodeId: 3,
    };
    const { fetch } = await openBuilder({
      [`GET /api/workflows/${ID}`]: () => json(200, workflow({ graph: chain })),
    });
    await focusStep('node_2');
    await user.keyboard('l');
    let dialog = await screen.findByRole('dialog', { name: 'Wires from Add a label (GitHub)' });
    const leadsTo = within(dialog).getByRole('combobox', { name: 'Leads to' });
    // node_1 already has a way in: a second one is a merge, refused and said in the dialog.
    leadsTo.focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('listbox');
    await user.keyboard('{ArrowDown}{Enter}'); // the trigger is not offered: node_1
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      "Branches can't merge: each step has one way in.",
    );
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Unlink node_1: node_2 stays on the canvas, unconnected, and can be linked back.
    await focusStep('node_1');
    await user.keyboard('l');
    dialog = await screen.findByRole('dialog', { name: 'Wires from Add a label (GitHub)' });
    within(dialog).getByRole('combobox', { name: 'Leads to' }).focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('listbox');
    await user.keyboard('{Home}{Enter}');
    await waitFor(async () =>
      expect((await lastGraph(fetch)).nodes.node_1).toMatchObject({ next: null }),
    );
    expect(document.querySelector('.vue-flow__node[data-id="node_2"]')).not.toBeNull();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText(/now ends here/)).toBeInTheDocument();

    // Delete removes the focused step and puts focus on the one before.
    await focusStep('node_1');
    await user.keyboard('{Delete}');
    await waitFor(() => expect(document.activeElement).toHaveAttribute('data-id', 'trigger'));
    expect(screen.getByText('Add a label (GitHub) removed')).toBeInTheDocument();

    await user.keyboard('?');
    const help = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(help).getByText('Remove the focused step')).toBeVisible();
  });

  it('copies two steps, pastes them, and undoes and redoes from the keyboard', async () => {
    const user = userEvent.setup();
    const chain: WorkflowGraph = {
      nodes: {
        trigger: { ...graph.nodes.trigger!, next: 'node_1' } as WorkflowGraph['nodes'][string],
        node_1: {
          kind: 'reaction',
          ref: 'github.add_label',
          params: { label: '{{ trigger.title }}' },
          next: 'node_2',
        },
        node_2: {
          kind: 'reaction',
          ref: 'discord.send_message',
          params: { content: 'Labelled {{ node_1.label }}' },
          next: null,
        },
      },
      nextNodeId: 3,
    };
    const { fetch } = await openBuilder({
      [`GET /api/workflows/${ID}`]: () => json(200, workflow({ graph: chain })),
    });
    const undo = await screen.findByRole('button', { name: 'Undo' });
    expect(undo).toBeDisabled();

    // Enter selects node_1, Shift+Enter adds node_2; Ctrl+C copies both.
    await focusStep('node_1');
    await user.keyboard('{Enter}');
    await focusStep('node_2');
    await user.keyboard('{Shift>}{Enter}{/Shift}');
    await waitFor(() =>
      expect(document.querySelectorAll('.vue-flow__node-step.selected')).toHaveLength(2),
    );
    expect(screen.queryByRole('complementary')).toBeNull();
    await focusStep('node_2');
    await user.keyboard('{Control>}c{/Control}');
    expect(await screen.findByText('2 steps copied')).toBeInTheDocument();

    await user.keyboard('{Control>}v{/Control}');
    expect(
      await screen.findByText('2 steps pasted after Send a message (Discord)'),
    ).toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toHaveAttribute('data-id', 'node_3'));
    await waitFor(async () => {
      const saved = await lastGraph(fetch);
      expect(saved.nodes.node_2).toMatchObject({ next: 'node_3' });
      expect(saved.nodes.node_3).toMatchObject({ params: { label: '{{ trigger.title }}' } });
      // The copy of node_2 uses the copy of node_1.
      expect(saved.nodes.node_4).toMatchObject({
        next: null,
        params: { content: 'Labelled {{ node_3.label }}' },
      });
    });

    await user.keyboard('{Control>}z{/Control}');
    expect(await screen.findByText('Undone')).toBeInTheDocument();
    await waitFor(async () => expect(await lastGraph(fetch)).toEqual(chain));
    expect(document.querySelector('.vue-flow__node[data-id="node_3"]')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(await screen.findByText('Redone')).toBeInTheDocument();
    await waitFor(async () => expect(Object.keys((await lastGraph(fetch)).nodes)).toHaveLength(5));
    expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled();
  });

  it('undoes a typed parameter in one step, and refuses to paste a second condition', async () => {
    const user = userEvent.setup();
    const withCondition: WorkflowGraph = {
      nodes: {
        trigger: { ...graph.nodes.trigger!, next: 'node_1' } as WorkflowGraph['nodes'][string],
        node_1: {
          kind: 'condition',
          ref: null,
          params: { join: 'AND', rules: [] },
          then: 'node_2',
          else: null,
        },
        node_2: { kind: 'reaction', ref: 'github.add_label', params: {}, next: null },
      },
      nextNodeId: 3,
    };
    const { fetch } = await openBuilder({
      [`GET /api/workflows/${ID}`]: () => json(200, workflow({ graph: withCondition })),
    });
    await focusStep('node_1');
    await user.keyboard('{Control>}c{/Control}');
    await focusStep('node_2');
    await user.keyboard('{Control>}v{/Control}');
    expect(await screen.findByRole('alert')).toHaveTextContent(/one condition/i);

    await focusStep('node_2');
    await user.keyboard('{Enter}');
    const panel = await screen.findByRole('complementary');
    await user.type(within(panel).getByRole('textbox', { name: /Label/ }), 'bug');
    await waitFor(async () =>
      expect((await lastGraph(fetch)).nodes.node_2).toMatchObject({ params: { label: 'bug' } }),
    );
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () =>
      expect((await lastGraph(fetch)).nodes.node_2).toMatchObject({ params: {} }),
    );
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  });

  it('draws saved places, moves a step with Alt + arrows, tidies up and undoes (#253)', async () => {
    const user = userEvent.setup();
    const { fetch } = await openBuilder({
      [`GET /api/workflows/${ID}`]: () =>
        json(200, workflow({ layout: { trigger: { x: 0, y: 0 }, node_1: { x: 640, y: 320 } } })),
    });
    const lastLayout = async () =>
      (await bodies(fetch, 'PUT')).at(-1)!.layout as Record<string, { x: number; y: number }>;
    const transform = (id: string) =>
      document.querySelector<HTMLElement>(`.vue-flow__node[data-id="${id}"]`)!.style.transform;
    await focusStep('node_1');
    expect(transform('node_1')).toMatch(/translate\(640px,\s*320px\)/);

    // Plain arrows still follow the wires; Alt + arrows moves the selected step.
    await user.keyboard('{Enter}');
    await screen.findByRole('complementary');
    await focusStep('node_1');
    await user.keyboard('{Alt>}{ArrowRight}{ArrowDown}{/Alt}');
    await waitFor(async () => {
      const layout = await lastLayout();
      expect(layout.node_1!.x).toBeGreaterThan(640);
      expect(layout.node_1!.y).toBeGreaterThan(320);
      expect(layout.trigger).toEqual({ x: 0, y: 0 });
    });
    expect(document.activeElement).toHaveAttribute('data-id', 'node_1');
    const moved = await lastLayout();
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toHaveAttribute('data-id', 'trigger');
    // The plain arrow did not move the selected step.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await lastLayout()).toEqual(moved);

    await user.click(screen.getByRole('button', { name: 'Tidy up the steps' }));
    expect(await screen.findByText('Steps tidied up')).toBeInTheDocument();
    await waitFor(async () => {
      const layout = await lastLayout();
      expect(layout.node_1!.x).toBeLessThan(640);
      expect(layout.node_1!.x).toBeGreaterThan(layout.trigger!.x);
    });
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect((await lastLayout()).node_1!.x).toBeGreaterThan(640));
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect((await lastLayout()).node_1).toEqual({ x: 640, y: 320 }));
  });

  it('shows a saved error under its field, then changes and removes the step', async () => {
    const user = userEvent.setup();
    const { fetch } = await openBuilder({
      [`GET /api/workflows/${ID}`]: () =>
        json(
          200,
          workflow({
            status: 'draft',
            errors: [{ code: 'missing_param', nodeId: 'node_1', param: 'label', message: 'x' }],
          }),
        ),
    });
    await screen.findByText('1 problem');
    // Enter on a focused node selects it, like a click.
    document.querySelector<HTMLElement>('[data-id="node_1"]')!.focus();
    await user.keyboard('{Enter}');
    const panel = await screen.findByRole('complementary', { name: 'Add a label' });
    const label = within(panel).getByRole('textbox', { name: 'Label' });
    expect(label).toBeInvalid();
    expect(label).toHaveAccessibleDescription('Required.');
    await user.type(label, 'bug');
    expect(label).toBeValid();
    await waitFor(async () =>
      expect((await lastGraph(fetch)).nodes.node_1).toMatchObject({ params: { label: 'bug' } }),
    );

    await user.click(within(panel).getByRole('button', { name: 'Change REAction' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change the REAction' });
    await user.click(within(dialog).getByRole('button', { name: /^Send a message/ }));
    await screen.findByRole('complementary', { name: 'Send a message' });
    await waitFor(async () =>
      expect((await lastGraph(fetch)).nodes.node_1).toMatchObject({
        ref: 'discord.send_message',
        params: { everyone: false },
      }),
    );

    await user.click(screen.getByRole('button', { name: 'Remove step' }));
    expect(screen.queryByRole('complementary')).toBeNull();
    await waitFor(async () => expect((await lastGraph(fetch)).nodes.node_1).toBeUndefined());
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
