import { render, screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import App from '../App.vue';

describe('App', () => {
  it('shows the home page', () => {
    render(App);
    expect(screen.getByRole('heading', { level: 1, name: 'AREA' })).toBeVisible();
    expect(screen.getByText('Coming soon.')).toBeVisible();
  });
});
