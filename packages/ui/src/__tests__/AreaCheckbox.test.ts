import { render, screen } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import AreaCheckbox from '../components/AreaCheckbox.vue';
import AreaSwitch from '../components/AreaSwitch.vue';
import { audit } from './axe';

describe('AreaCheckbox', () => {
  it('toggles with Space and reports its state', async () => {
    const { emitted } = render(AreaCheckbox, { props: { label: 'Remember me' } });
    const box = screen.getByRole('checkbox', { name: 'Remember me' });
    expect(box).not.toBeChecked();
    await userEvent.tab();
    await userEvent.keyboard(' ');
    expect(emitted('update:modelValue')?.at(-1)).toEqual([true]);
    expect(await audit()).toHaveNoViolations();
  });

  it('exposes the indeterminate state', () => {
    render(AreaCheckbox, { props: { label: 'All', modelValue: 'indeterminate' } });
    expect(screen.getByRole('checkbox', { name: 'All' })).toHaveAttribute('aria-checked', 'mixed');
  });
});

describe('AreaSwitch', () => {
  it('is a labelled switch toggled by the keyboard', async () => {
    const { emitted } = render(AreaSwitch, { props: { label: 'Activer le workflow' } });
    const toggle = screen.getByRole('switch', { name: 'Activer le workflow' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    toggle.focus();
    await userEvent.keyboard(' ');
    expect(emitted('update:modelValue')?.at(-1)).toEqual([true]);
    expect(await audit()).toHaveNoViolations();
  });
});

describe('AreaSwitch hideLabel', () => {
  it('keeps the accessible name when the label is visually hidden', () => {
    render(AreaSwitch, { props: { label: 'Enable Daily digest', hideLabel: true } });
    expect(screen.getByRole('switch', { name: 'Enable Daily digest' })).toBeInTheDocument();
  });
});
