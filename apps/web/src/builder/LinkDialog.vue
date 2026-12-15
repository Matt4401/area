<script setup lang="ts">
import { AreaButton, AreaDialog, AreaSelect } from '@area/ui';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useBuilderStore } from '../stores/builder';
import { connect, disconnect, pointers, target, type Branch, type EditResult } from './graph';

/**
 * Wires from one node, from the keyboard (#251): where each of its slots leads,
 * or "ends here". Every change goes through the same guard as a wire drawn with
 * the mouse, and a refusal is said inside the dialog.
 */
const { nodeId, nameOf } = defineProps<{ nodeId: string; nameOf: (id: string) => string }>();
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{ changed: [from: string, branch: Branch, to: string | null] }>();

const { t } = useI18n();
const store = useBuilderStore();

const node = computed(() => store.graph.nodes[nodeId]);
const slots = computed<Branch[]>(() =>
  node.value ? pointers(node.value).map(([branch]) => branch) : [],
);
const END = '-';
const options = computed(() => [
  { value: END, label: t('builder.links.end') },
  ...Object.keys(store.graph.nodes)
    .filter((id) => id !== nodeId && id !== 'trigger')
    .map((id) => ({ value: id, label: nameOf(id) })),
]);

function relink(branch: Branch, to: string | undefined) {
  if (!to) return;
  const slot = { from: nodeId, branch };
  const result: EditResult =
    to === END ? disconnect(store.graph, slot) : connect(store.graph, slot, to);
  if (store.edit(result)) emit('changed', nodeId, branch, to === END ? null : to);
}
</script>

<template>
  <AreaDialog
    v-model:open="open"
    :title="t('builder.links.title', { name: nameOf(nodeId) })"
    :description="t('builder.links.hint')"
    :close-label="t('builder.links.done')"
  >
    <AreaSelect
      v-for="branch in slots"
      :key="branch"
      :label="t(`builder.links.${branch}`)"
      :options="options"
      :model-value="target(store.graph, { from: nodeId, branch }) ?? END"
      :disabled="!store.editable"
      @update:model-value="(to?: string) => relink(branch, to)"
    />
    <p
      v-if="store.refusal"
      role="alert"
      class="rounded-medium bg-error-container px-3.5 py-2.5 text-body-medium text-on-error-container"
    >
      {{ t(`builder.refused.${store.refusal}`) }}
    </p>
    <template #actions="{ close }">
      <AreaButton variant="text" @click="close">{{ t('builder.links.done') }}</AreaButton>
    </template>
  </AreaDialog>
</template>
