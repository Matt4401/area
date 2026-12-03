import { screen } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { LOCALE_STORAGE_KEY } from '../i18n';
import { renderApp } from './render-app';

describe('App', () => {
  it('shows the home page', async () => {
    await renderApp();
    expect(screen.getByRole('heading', { level: 1, name: 'AREA' })).toBeVisible();
    expect(screen.getByText('Coming soon.')).toBeVisible();
  });

  it('switches every visible string and the document language', async () => {
    const user = userEvent.setup();
    await renderApp();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'fr');

    expect(await screen.findByText('Bientôt disponible.')).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Langue' })).toHaveValue('fr');
    expect(screen.getByRole('link', { name: 'Aller au contenu principal' })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('fr');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('fr');
  });

  it('shows a translated not found page for unknown routes', async () => {
    await renderApp({ path: '/does/not/exist', locale: 'fr' });
    expect(await screen.findByRole('heading', { name: 'Page introuvable' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Retour à l’accueil' })).toHaveAttribute('href', '/');
  });

  it('lets a keyboard user reach every control in order', async () => {
    const user = userEvent.setup();
    await renderApp();

    await user.tab();
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('link', { name: 'AREA' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('combobox', { name: 'Language' })).toHaveFocus();
  });
});
