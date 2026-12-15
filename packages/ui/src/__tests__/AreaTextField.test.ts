import { render, screen } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import AreaTextField from '../components/AreaTextField.vue';
import { audit } from './axe';

describe('AreaTextField', () => {
  it('labels the input and binds v-model', async () => {
    const { emitted } = render(AreaTextField, {
      props: { label: 'Adresse e-mail', type: 'email' },
    });
    await userEvent.type(screen.getByLabelText('Adresse e-mail'), 'a@b.fr');
    expect(emitted('update:modelValue')?.at(-1)).toEqual(['a@b.fr']);
    expect(await audit()).toHaveNoViolations();
  });

  it('announces the supporting text', () => {
    render(AreaTextField, {
      props: { label: 'Password', supportingText: 'At least 12 characters' },
    });
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('At least 12 characters');
  });

  it('marks an error as invalid and describes it', async () => {
    render(AreaTextField, {
      props: { label: 'Email', supportingText: 'Work email', error: 'Email already used' },
    });
    const input = screen.getByLabelText('Email');
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription('Email already used');
    expect(await audit()).toHaveNoViolations();
  });

  it('edits long text in a labelled text area', async () => {
    const { emitted } = render(AreaTextField, { props: { label: 'Message', multiline: true } });
    const area = screen.getByRole('textbox', { name: 'Message' });
    expect(area.tagName).toBe('TEXTAREA');
    await userEvent.type(area, 'Hi{Enter}there');
    expect(emitted('update:modelValue')?.at(-1)).toEqual(['Hi\nthere']);
    expect(await audit()).toHaveNoViolations();
  });

  it('passes the bounds of a number field and keeps its value a string', async () => {
    const { emitted } = render(AreaTextField, {
      props: { label: 'Count', type: 'number', min: 1, max: 10 },
    });
    const input = screen.getByRole('spinbutton', { name: 'Count' });
    expect(input).toHaveAttribute('min', '1');
    expect(input).toHaveAttribute('max', '10');
    await userEvent.type(input, '7');
    expect(emitted('update:modelValue')?.at(-1)).toEqual(['7']);
  });
});
