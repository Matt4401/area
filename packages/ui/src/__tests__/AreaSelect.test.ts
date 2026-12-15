import { render, screen, waitFor } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import AreaCombobox from '../components/AreaCombobox.vue';
import AreaSelect from '../components/AreaSelect.vue';
import { audit } from './axe';

const options = [
  { value: 'github', label: 'GitHub' },
  { value: 'discord', label: 'Discord' },
  { value: 'gmail', label: 'Gmail' },
];

describe('AreaSelect', () => {
  it('opens from the keyboard and selects an option', async () => {
    const { emitted } = render(AreaSelect, {
      props: { label: 'Service', options, placeholder: 'Choose' },
    });
    const trigger = screen.getByRole('combobox', { name: 'Service' });
    expect(await audit()).toHaveNoViolations();
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    expect(await audit()).toHaveNoViolations();
    await waitFor(() => expect(screen.getByRole('option', { name: 'GitHub' })).toHaveFocus());
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(emitted('update:modelValue')?.at(-1)).toEqual(['discord']);
  });
});

describe('AreaCombobox', () => {
  const props = { label: 'Trigger key', options, emptyText: 'No match', toggleLabel: 'Show keys' };

  it('filters as the user types and selects with the keyboard', async () => {
    const { emitted } = render(AreaCombobox, { props });
    const input = screen.getByRole('combobox', { name: 'Trigger key' });
    await userEvent.click(input);
    await userEvent.type(input, 'dis');
    const listed = await screen.findAllByRole('option');
    expect(listed.map((o) => o.textContent?.trim())).toEqual(['Discord']);
    expect(await audit()).toHaveNoViolations();
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(emitted('update:modelValue')?.at(-1)).toEqual(['discord']);
  });

  it('says so when nothing matches', async () => {
    render(AreaCombobox, { props });
    const input = screen.getByRole('combobox', { name: 'Trigger key' });
    await userEvent.click(input);
    await userEvent.type(input, 'zzz');
    expect(await screen.findByText('No match')).toBeInTheDocument();
  });

  it('names its toggle button', () => {
    render(AreaCombobox, { props });
    expect(screen.getByRole('button', { name: 'Show keys' })).toBeInTheDocument();
  });
});
