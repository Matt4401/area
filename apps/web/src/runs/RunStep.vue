<script setup lang="ts">
import type { RunNode, WorkflowNode } from '@area/contracts';
import { Handle, Position } from '@xyflow/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useCatalogue } from '../builder/catalogue';
import RunStatusChip from './RunStatusChip.vue';

/** A node of the run on the read-only canvas: what it is, its status, and why (#232). */
const { data } = defineProps<{
  data: { node: WorkflowNode; result: RunNode; selected: boolean; reused: boolean };
}>();

const { t } = useI18n();
const { nodes } = useCatalogue();
const entry = computed(() => (data.node.ref ? nodes.value.get(data.node.ref) : undefined));
const kindLabel = computed(() => {
  if (data.node.kind === 'condition') return t('builder.kind.condition');
  const kind = t(data.node.kind === 'trigger' ? 'builder.kind.trigger' : 'builder.kind.reaction');
  return entry.value ? `${kind} · ${entry.value.service.label}` : kind;
});
const title = computed(() =>
  data.node.kind === 'condition'
    ? t('builder.conditionTitle')
    : (entry.value?.label ?? data.node.ref ?? ''),
);
/** One line on why the node is as it is. */
const detail = computed(() => {
  const r = data.result;
  if (r.status === 'failed' && r.error)
    return r.tries > 1
      ? t('runs.step.failedTries', { n: r.tries, code: r.error.code })
      : r.error.code;
  if (r.status === 'canceled') return t('runs.step.canceled');
  if (r.status === 'skipped') return t('runs.step.skipped');
  if (r.branch) return t('runs.step.branch', { branch: t(`builder.branch.${r.branch}`) });
  if (r.status === 'running' && r.tries > 0) return t('runs.step.retrying', { n: r.tries + 1 });
  if (data.reused) return t('runs.step.reused');
  return '';
});
const dimmed = computed(() => ['pending', 'skipped', 'canceled'].includes(data.result.status));
</script>

<template>
  <div
    class="relative flex w-56 flex-col gap-1 rounded-large border border-t-4 bg-surface-container px-3.5 py-3 text-on-surface"
    :class="[
      data.result.status === 'failed'
        ? 'border-error border-t-error'
        : data.result.status === 'running'
          ? 'run-live border-primary border-t-primary'
          : data.result.status === 'succeeded'
            ? 'border-outline-variant border-t-primary'
            : 'border-outline-variant',
      { 'border-dashed opacity-70': dimmed },
      { 'outline-3 outline-offset-2 outline-primary': data.selected },
    ]"
  >
    <Handle v-if="data.node.kind !== 'trigger'" type="target" :position="Position.Left" />
    <span class="text-label-small tracking-wide text-on-surface-variant uppercase">
      {{ kindLabel }}
    </span>
    <span class="text-title-small">{{ title }}</span>
    <RunStatusChip :status="data.result.status" />
    <span v-if="detail" class="text-body-small text-on-surface-variant">{{ detail }}</span>
    <template v-if="data.node.kind === 'condition'">
      <Handle id="then" type="source" :position="Position.Right" class="!top-1/3" />
      <Handle id="else" type="source" :position="Position.Right" class="!top-2/3" />
    </template>
    <Handle v-else id="next" type="source" :position="Position.Right" />
  </div>
</template>
