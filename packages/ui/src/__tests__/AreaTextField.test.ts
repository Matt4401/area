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
});
