import { render, screen } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import AreaButton from '../components/AreaButton.vue';
import { audit } from './axe';

describe('AreaButton', () => {
  it.each(['filled', 'tonal', 'outlined', 'text'] as const)('%s is accessible', async (variant) => {
    render(AreaButton, { props: { variant }, slots: { default: 'Save' } });
    expect(await audit()).toHaveNoViolations();
  });

  it('is a non-submitting button activated by the keyboard', async () => {
    const onClick = vi.fn();
    render(AreaButton, { attrs: { onClick }, slots: { default: 'Save' } });
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toHaveAttribute('type', 'button');
    await userEvent.tab();
    expect(button).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('does not fire when disabled', async () => {
    const onClick = vi.fn();
    render(AreaButton, {
      props: { disabled: true },
      attrs: { onClick },
      slots: { default: 'Save' },
    });
    await userEvent.click(screen.getByRole('button'));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('axe gate', () => {
  it('catches a real violation', async () => {
    document.body.innerHTML = '<main><button></button></main>';
    expect((await audit()).violations.map((v) => v.id)).toContain('button-name');
  });
});
