<script setup lang="ts">
import { AreaIcon } from '@area/ui';
import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from '@xyflow/vue';
import { computed, inject } from 'vue';
import { useI18n } from 'vue-i18n';
import { useBuilderStore } from '../stores/builder';
import { BUILDER } from './context';
import type { Slot } from './graph';

/** A wire between two steps, with its branch name and a "+" to insert a step on it. */
const props = defineProps<EdgeProps & { data: { slot: Slot; insertable: boolean } }>();

const { t } = useI18n();
const store = useBuilderStore();
const actions = inject(BUILDER)!;

const geometry = computed(() =>
  getBezierPath({
    sourceX: props.sourceX,
    sourceY: props.sourceY,
    sourcePosition: props.sourcePosition,
    targetX: props.targetX,
    targetY: props.targetY,
    targetPosition: props.targetPosition,
  }),
);
const branch = computed(() => props.data.slot.branch);
const label = computed(() =>
  t(
    branch.value === 'then'
      ? 'builder.addInThen'
      : branch.value === 'else'
        ? 'builder.addInElse'
        : 'builder.addAfter',
    { name: actions.nameOf(props.data.slot.from) },
  ),
);
</script>

<template>
  <BaseEdge :id="id" :path="geometry[0]" />
  <EdgeLabelRenderer>
    <div
      class="nodrag nopan pointer-events-auto absolute flex items-center gap-1"
      :style="{
        transform: `translate(-50%, -50%) translate(${geometry[1]}px, ${geometry[2]}px)`,
      }"
    >
      <span
        v-if="branch !== 'next'"
        class="rounded-small bg-tertiary-container px-2 text-label-small text-on-tertiary-container"
      >
        {{ t(`builder.branch.${branch}`) }}
      </span>
      <button
        v-if="data.insertable"
        type="button"
        class="state-layer grid size-7 place-items-center rounded-full bg-primary-container text-on-primary-container shadow"
        :aria-label="label"
        :disabled="!store.editable"
        @click="actions.insert(data.slot)"
      >
        <AreaIcon name="add" :size="18" />
      </button>
    </div>
  </EdgeLabelRenderer>
</template>
