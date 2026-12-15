import { screen, waitFor, within } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import { axe } from 'vitest-axe';
import { describe, expect, it } from 'vitest';
import { LOCALE_STORAGE_KEY } from '../i18n';
import { safeRedirect } from '../router/redirect';
import { json, problem, renderApp, signedIn, signedOut } from './render-app';

const workflow = (name: string, extra: object = {}) => ({
  id: crypto.randomUUID(),
  name,
  status: 'valid',
  enabled: true,
  version: 1,
  updatedAt: '2026-12-14T08:00:00Z',
  ...extra,
});
const withWorkflows = (list: object[]) => ({
  ...signedIn,
  'GET /api/workflows': () => json(200, list),
});
const audit = () => axe(document.body, { rules: { 'color-contrast': { enabled: false } } });

describe('route guard', () => {
  it('sends a signed-out visitor to the login page, keeping where they wanted to go', async () => {
    const { router } = await renderApp({ path: '/runs', backend: signedOut });
    expect(router.currentRoute.value.name).toBe('login');
    expect(router.currentRoute.value.query.redirect).toBe('/runs');
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in to AREA' })).toBeVisible();
  });

  it('sends a signed-in user away from the login page to the page they asked for', async () => {
    const { router } = await renderApp({ path: '/login?redirect=/runs' });
    expect(router.currentRoute.value.fullPath).toBe('/runs');
  });

  it('only redirects inside the app', () => {
    expect(safeRedirect('/runs?x=1')).toBe('/runs?x=1');
    for (const bad of ['//evil.test', '/\\evil.test', 'https://evil.test', undefined, ['/runs']]) {
      expect(safeRedirect(bad)).toBe('/workflows');
    }
  });

  it('shows the not found page without asking who is signed in', async () => {
    const { fetch } = await renderApp({
      path: '/does/not/exist',
      locale: 'fr',
      backend: signedOut,
    });
    expect(await screen.findByRole('heading', { name: 'Page introuvable' })).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('app shell', () => {
  it('shows a navigation rail on wide windows, with the current page marked', async () => {
    await renderApp({ path: '/workflows', backend: withWorkflows([]) });
    const nav = await screen.findByRole('navigation', { name: 'Main navigation' });
    expect(within(nav).getByRole('link', { name: 'Workflows' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: 'Runs' })).not.toHaveAttribute('aria-current');
    expect(within(nav).getByRole('link', { name: 'New workflow' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Workflows' })).toBeVisible();
    expect(document.title).toBe('Workflows · AREA');
    expect(await audit()).toHaveNoViolations();
  });

  it('shows the same destinations in a bottom bar on narrow windows', async () => {
    await renderApp({ path: '/services', width: 400 });
    const navs = await screen.findAllByRole('navigation', { name: 'Main navigation' });
    expect(navs).toHaveLength(1);
    const links = within(navs[0]!)
      .getAllByRole('link')
      .map((l) => l.textContent?.trim());
    expect(links).toEqual(['Workflows', 'Services', 'Runs', 'Settings']);
    expect(screen.getByRole('link', { name: 'New workflow' })).toBeInTheDocument();
    expect(await audit()).toHaveNoViolations();
  });

  it('navigates between destinations', async () => {
    const user = userEvent.setup();
    const { router } = await renderApp({ path: '/workflows', backend: withWorkflows([]) });
    await user.click(await screen.findByRole('link', { name: 'Settings' }));
    await waitFor(() => expect(router.currentRoute.value.name).toBe('settings'));
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  });

  it('translates the shell and remembers the language', async () => {
    const user = userEvent.setup();
    await renderApp({ path: '/workflows', backend: withWorkflows([]) });
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Language' }), 'fr');
    expect(await screen.findByRole('navigation', { name: 'Navigation principale' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Exécutions' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
    expect(document.documentElement.lang).toBe('fr');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('fr');
  });

  it('starts keyboard navigation with the skip link, then the rail', async () => {
    const user = userEvent.setup();
    await renderApp({ path: '/workflows', backend: withWorkflows([]) });
    await screen.findByRole('navigation');
    await user.tab();
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('link', { name: 'New workflow' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('link', { name: 'Workflows' })).toHaveFocus();
  });

  it('logs out and returns to the login page', async () => {
    const user = userEvent.setup();
    let session = true;
    const { router, fetch } = await renderApp({
      path: '/workflows',
      backend: {
        'GET /api/auth/me': () => (session ? json(200, signedIn) : problem(401, 'unauthorized')),
        'GET /api/workflows': () => json(200, []),
        'POST /api/auth/logout': () => ((session = false), json(204)),
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Log out' }));
    await waitFor(() => expect(router.currentRoute.value.name).toBe('login'));
    expect(
      fetch.mock.calls.some(([r]) => r.method === 'POST' && r.url.endsWith('/api/auth/logout')),
    ).toBe(true);
  });
});

describe('workflows page', () => {
  it('lists the workflows from the API', async () => {
    await renderApp({
      path: '/workflows',
      backend: withWorkflows([
        workflow('Daily digest'),
        workflow('Star tracker', { status: 'draft', enabled: false }),
      ]),
    });
    expect(await screen.findByText('Daily digest')).toBeVisible();
    expect(screen.getByRole('switch', { name: 'Enable Daily digest' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    const draft = screen.getByRole('switch', { name: 'Enable Star tracker' });
    expect(draft).toBeDisabled();
    expect(screen.getByText(/Draft ·/)).toBeVisible();
    expect(await audit()).toHaveNoViolations();
  });

  it('shows a loading state, then an empty state with a way to create one', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await renderApp({
      path: '/workflows',
      backend: { ...signedIn, 'GET /api/workflows': async () => (await gate, json(200, [])) },
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Loading workflows…');
    release();
    expect(await screen.findByText('No workflow yet.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Create a workflow' })).toHaveAttribute(
      'href',
      '/workflows/new',
    );
  });

  it('shows an error with a retry', async () => {
    const user = userEvent.setup();
    let fail = true;
    await renderApp({
      path: '/workflows',
      backend: {
        ...signedIn,
        'GET /api/workflows': () => (fail ? problem(403, 'forbidden') : json(200, [])),
      },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The workflows could not be loaded.',
    );
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No workflow yet.')).toBeVisible();
  });

  it('enables a workflow through the API', async () => {
    const user = userEvent.setup();
    const wf = workflow('Daily digest', { enabled: false });
    const { fetch } = await renderApp({
      path: '/workflows',
      backend: {
        ...withWorkflows([wf]),
        [`PATCH /api/workflows/${wf.id}`]: () => json(200, { ...wf, enabled: true }),
      },
    });
    await user.click(await screen.findByRole('switch', { name: 'Enable Daily digest' }));
    await waitFor(() => {
      const patch = fetch.mock.calls.find(([r]) => r.method === 'PATCH');
      expect(patch).toBeDefined();
    });
    const [request] = fetch.mock.calls.find(([r]) => r.method === 'PATCH')!;
    expect(await request.clone().json()).toEqual({ enabled: true });
  });

  it('explains why an invalid workflow cannot be enabled', async () => {
    const user = userEvent.setup();
    const wf = workflow('Broken', { enabled: false });
    await renderApp({
      path: '/workflows',
      backend: {
        ...withWorkflows([wf]),
        [`PATCH /api/workflows/${wf.id}`]: () => problem(422, 'workflow_invalid'),
      },
    });
    await user.click(await screen.findByRole('switch', { name: 'Enable Broken' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This workflow has errors');
  });
});
