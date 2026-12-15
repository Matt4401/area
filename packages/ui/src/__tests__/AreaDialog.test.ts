import { render, screen, waitFor } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { defineComponent } from 'vue';
import AreaButton from '../components/AreaButton.vue';
import AreaDialog from '../components/AreaDialog.vue';
import { audit } from './axe';

const Harness = defineComponent({
  components: { AreaButton, AreaDialog },
  template: `
    <AreaDialog title="Supprimer le workflow ?" close-label="Fermer" description="Cette action est définitive.">
      <template #trigger><AreaButton>Supprimer</AreaButton></template>
      <template #actions="{ close }"><AreaButton variant="text" @click="close">Annuler</AreaButton></template>
    </AreaDialog>`,
});

describe('AreaDialog', () => {
  it('opens as a named modal dialog with focus inside', async () => {
    render(Harness);
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer' }));
    const dialog = await screen.findByRole('dialog', { name: 'Supprimer le workflow ?' });
    expect(dialog).toHaveAccessibleDescription('Cette action est définitive.');
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    expect(await audit()).toHaveNoViolations();
  });

  it('closes on Escape and returns focus to the trigger', async () => {
    render(Harness);
    const trigger = screen.getByRole('button', { name: 'Supprimer' });
    await userEvent.click(trigger);
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it('closes from the named close button and from an action', async () => {
    render(Harness);
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Fermer' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
