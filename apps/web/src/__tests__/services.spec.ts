import { aboutJson, type AboutService } from '@area/contracts';
import { screen, within } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { json, problem, renderApp, signedIn } from './render-app';

const node = (id: string, label: string, extra: object = {}) => ({
  id,
  label: { en: label },
  description: { en: `${label}, in English` },
  params: [],
  outputs: [],
  ...extra,
});

const service = (name: string, extra: Partial<AboutService> = {}): AboutService => ({
  schemaVersion: 1,
  name,
  version: '1.0.0',
  displayName: { en: `${name} service` },
  description: { en: `What ${name} does` },
  // eslint-disable-next-line no-restricted-syntax -- connector data, not a UI colour
  color: '#336699',
  auth: { type: 'none' },
  actions: [],
  reactions: [],
  iconUrl: null,
  available: true,
  lastSeenAt: '2026-12-14T13:02:00Z',
  ...extra,
});

// Parsed with the contract, so the fixture cannot drift from what core serves.
const about = (services: AboutService[]) =>
  aboutJson.parse({ schemaVersion: 1, generatedAt: '2026-12-14T14:00:00Z', services });

const withAbout = (services: AboutService[]) => ({
  ...signedIn,
  'GET /api/about.json': () => json(200, about(services)),
});

const audit = () => axe(document.body, { rules: { 'color-contrast': { enabled: false } } });

describe('services page', () => {
  it('lists whatever about.json sends, with its nodes on demand', async () => {
    const user = userEvent.setup();
    await renderApp({
      path: '/services',
      backend: withAbout([
        // A name no code in apps/web knows: the list comes from the document only.
        service('zz-made-up', {
          displayName: { en: 'Made Up', fr: 'Inventé' },
          auth: { type: 'oauth2', scopes: ['read'] },
          iconUrl: '/api/icons/zz-made-up.0123456789ab.svg',
          actions: [
            node('zz-made-up.thing_happened', 'Thing happened'),
            node('zz-made-up.old_thing', 'Old thing', { deprecated: true }),
          ],
          reactions: [node('zz-made-up.do_it', 'Do it')],
        }),
      ]),
    });

    const row = await screen.findByRole('button', { name: 'Made Up' });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(row).toHaveAccessibleDescription(
      /What zz-made-up does.*2 Actions.*1 REAction.*Account needed/,
    );
    expect(screen.queryByText('Thing happened')).not.toBeVisible();

    await user.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    const panel = document.getElementById(row.getAttribute('aria-controls')!)!;
    expect(within(panel).getByText('Thing happened')).toBeVisible();
    expect(within(panel).getByText('Do it')).toBeVisible();
    expect(within(panel).getByText('Deprecated')).toBeVisible();
    expect(await audit()).toHaveNoViolations();
  });

  it('marks an unavailable service and keeps its nodes listed', async () => {
    const user = userEvent.setup();
    await renderApp({
      path: '/services',
      backend: withAbout([
        service('weather', {
          available: false,
          reactions: [node('weather.alert', 'Send an alert')],
        }),
      ]),
    });
    const row = await screen.findByRole('button', { name: /weather service/ });
    expect(row).toHaveAccessibleDescription(/Not responding since/);
    expect(screen.getByText('Unavailable')).toBeVisible();
    await user.click(row);
    expect(screen.getByText('Send an alert')).toBeVisible();
  });

  it('shows texts in French and falls back to English, marked as such', async () => {
    await renderApp({
      path: '/services',
      locale: 'fr',
      backend: withAbout([
        service('discord', {
          displayName: { en: 'Discord' },
          description: { en: 'Messages', fr: 'Messages et salons' },
          actions: [node('discord.posted', 'Message posted')],
        }),
      ]),
    });
    const name = await screen.findByText('Discord');
    expect(name).toHaveAttribute('lang', 'en');
    expect(screen.getByText('Messages et salons')).not.toHaveAttribute('lang');
    expect(screen.getByText('1 Action')).toBeVisible();
    expect(screen.getByText('0 REAction')).toBeVisible();
  });

  it('shows loading, error with retry, then the empty state', async () => {
    const user = userEvent.setup();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let fail = true;
    await renderApp({
      path: '/services',
      backend: {
        ...signedIn,
        'GET /api/about.json': async () => {
          await gate;
          return fail ? problem(403, 'forbidden') : json(200, about([]));
        },
      },
    });
    expect(await screen.findByRole('list', { name: 'Loading services…' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    release();
    expect(await screen.findByRole('alert')).toHaveTextContent('The services could not be loaded.');
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/No service yet/)).toBeVisible();
  });
});
