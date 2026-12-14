<script setup lang="ts">
import { AreaIcon } from '@area/ui';
import { Handle, Position } from '@xyflow/vue';
import { computed, inject } from 'vue';
import { useI18n } from 'vue-i18n';
import { useBuilderStore } from '../stores/builder';
import { useCatalogue } from './catalogue';
import { BUILDER } from './context';

/** A node of the workflow on the canvas: kind, service, label, error count. */
const { data } = defineProps<{ data: { nodeId: string } }>();

const { t } = useI18n();
const store = useBuilderStore();
const { nodes } = useCatalogue();
const actions = inject(BUILDER)!;

const node = computed(() => store.graph.nodes[data.nodeId]);
const entry = computed(() => (node.value?.ref ? nodes.value.get(node.value.ref) : undefined));
const problems = computed(() => store.errors.filter((e) => e.nodeId === data.nodeId).length);
const kindLabel = computed(() => {
  if (node.value?.kind === 'condition') return t('builder.kind.condition');
  const kind = t(node.value?.kind === 'trigger' ? 'builder.kind.trigger' : 'builder.kind.reaction');
  return entry.value ? `${kind} · ${entry.value.service.label}` : kind;
});
const title = computed(() => {
  if (node.value?.kind === 'condition') return t('builder.conditionTitle');
  return entry.value?.label ?? node.value?.ref ?? '';
});
</script>

<template>
  <div
    v-if="node"
    class="relative flex w-56 flex-col gap-1 rounded-large border border-t-4 bg-surface-container px-3.5 py-3 text-on-surface"
    :class="[
      problems ? 'border-error' : 'border-outline-variant',
      { 'outline-3 outline-offset-2 outline-primary': store.selected === data.nodeId },
      node.kind === 'trigger'
        ? 'border-t-primary'
        : node.kind === 'condition'
          ? 'border-t-tertiary'
          : '',
    ]"
  >
    <Handle v-if="node.kind !== 'trigger'" type="target" :position="Position.Left" />
    <span
      v-if="problems"
      class="absolute -top-2.5 -right-2.5 rounded-full bg-error px-2 text-label-small text-on-error"
    >
      {{ t('builder.problems', problems) }}
    </span>
    <span class="text-label-small tracking-wide text-on-surface-variant uppercase">
      {{ kindLabel }}
    </span>
    <span class="text-title-small">{{ title }}</span>
    <div class="nodrag nopan mt-1 flex justify-end gap-1">
      <button
        v-if="node.kind === 'trigger'"
        type="button"
        class="state-layer grid size-8 place-items-center rounded-full text-on-surface-variant"
        :aria-label="t('builder.changeTrigger')"
        :disabled="!store.editable"
        @click="actions.insert(null)"
      >
        <AreaIcon name="edit" :size="18" />
      </button>
      <button
        v-else
        type="button"
        class="state-layer grid size-8 place-items-center rounded-full text-on-surface-variant"
        :aria-label="t('builder.remove', { name: actions.nameOf(data.nodeId) })"
        :disabled="!store.editable"
        @click="actions.remove(data.nodeId)"
      >
        <AreaIcon name="delete" :size="18" />
      </button>
    </div>
    <template v-if="node.kind === 'condition'">
      <Handle id="then" type="source" :position="Position.Right" class="!top-1/3" />
      <Handle id="else" type="source" :position="Position.Right" class="!top-2/3" />
    </template>
    <Handle v-else id="next" type="source" :position="Position.Right" />
  </div>
</template>
