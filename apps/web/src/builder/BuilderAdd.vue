<script setup lang="ts">
import { AreaIcon } from '@area/ui';
import { Handle, Position } from '@xyflow/vue';
import { computed, inject } from 'vue';
import { useI18n } from 'vue-i18n';
import { useBuilderStore } from '../stores/builder';
import { BUILDER } from './context';
import type { Slot } from './graph';

/** An open end of the workflow: adds a step there, or the trigger of an empty workflow. */
const { data } = defineProps<{ data: { slot: Slot | null } }>();

const { t } = useI18n();
const store = useBuilderStore();
const actions = inject(BUILDER)!;

const label = computed(() => {
  const slot = data.slot;
  if (!slot) return t('builder.addTrigger');
  const name = actions.nameOf(slot.from);
  if (slot.branch === 'then') return t('builder.addInThen', { name });
  if (slot.branch === 'else') return t('builder.addInElse', { name });
  return t('builder.addAfter', { name });
});
</script>

<template>
  <Handle v-if="data.slot" type="target" :position="Position.Left" :connectable="false" />
  <button
    v-if="!data.slot"
    type="button"
    class="nodrag nopan flex w-64 flex-col items-center gap-1 rounded-large border border-dashed border-outline px-4 py-5 text-body-medium text-on-surface-variant"
    :disabled="!store.editable"
    @click="actions.insert(null)"
  >
    {{ t('builder.emptyHint') }}
    <span class="text-label-large text-primary">+ {{ label }}</span>
  </button>
  <button
    v-else
    type="button"
    class="nodrag nopan state-layer grid size-8 place-items-center rounded-full bg-primary-container text-on-primary-container shadow"
    :aria-label="label"
    :disabled="!store.editable"
    @click="actions.insert(data.slot)"
  >
    <AreaIcon name="add" :size="20" />
  </button>
</template>
