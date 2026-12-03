import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { renderApp } from './render-app';

describe('App', () => {
  it('shows the home page', async () => {
    await renderApp();
    expect(screen.getByRole('heading', { level: 1, name: 'AREA' })).toBeVisible();
    expect(screen.getByText('Coming soon.')).toBeVisible();
  });

  it('shows a not found page for unknown routes', async () => {
    await renderApp({ path: '/does/not/exist' });
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/');
  });
});
