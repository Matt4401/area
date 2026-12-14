import { render, screen } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import AreaIconButton from '../components/AreaIconButton.vue';
import { audit } from './axe';

describe('AreaIconButton', () => {
  it.each(['standard', 'inherit'] as const)('%s tone is accessible', async (tone) => {
    render(AreaIconButton, { props: { icon: 'close', label: 'Close', tone } });
    expect(await audit()).toHaveNoViolations();
  });

  it('is named and titled by its label, and activated by the keyboard', async () => {
    const onClick = vi.fn();
    render(AreaIconButton, { props: { icon: 'close', label: 'Close' }, attrs: { onClick } });
    const button = screen.getByRole('button', { name: 'Close' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveAttribute('title', 'Close');
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('does not fire when disabled', async () => {
    const onClick = vi.fn();
    render(AreaIconButton, {
      props: { icon: 'close', label: 'Close', disabled: true },
      attrs: { onClick },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClick).not.toHaveBeenCalled();
  });
});
