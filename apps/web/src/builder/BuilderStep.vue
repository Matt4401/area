<script setup lang="ts">
import type { NodeStatus } from '@area/contracts';
import { AreaIcon } from '@area/ui';
import { Handle, Position } from '@xyflow/vue';
import { computed, inject } from 'vue';
import { useI18n } from 'vue-i18n';
import { useBuilderStore } from '../stores/builder';
import { useCatalogue } from './catalogue';
import { isUnary } from './condition';
import { useDataKeys } from './data';
import { BUILDER } from './context';
import RunStatusChip from '../runs/RunStatusChip.vue';

/** A node of the workflow on the canvas: kind, service, label, error count. */
const { data } = defineProps<{ data: { nodeId: string; run?: NodeStatus } }>();

const { t } = useI18n();
const store = useBuilderStore();
const { nodes } = useCatalogue();
const actions = inject(BUILDER)!;

const node = computed(() => store.graph.nodes[data.nodeId]);
const entry = computed(() => (node.value?.ref ? nodes.value.get(node.value.ref) : undefined));
const { describe } = useDataKeys();
/** The rules of a condition in words, e.g. "Trigger › Title contains “bug”, or …". */
const summary = computed(() => {
  if (node.value?.kind !== 'condition') return undefined;
  const { join, rules } = node.value.params;
  if (!rules.length) return t('builder.condition.noRules');
  return rules
    .map((rule) =>
      t(`builder.condition.says.${isUnary(rule.operator) ? 'unary' : 'compare'}`, {
        key: describe(rule.key)?.label ?? rule.key,
        op: t(`builder.condition.op.${rule.operator}`),
        value: String(rule.value ?? ''),
      }),
    )
    .join(t(join === 'AND' ? 'builder.condition.andJoin' : 'builder.condition.orJoin'));
});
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
      { 'outline-3 outline-offset-2 outline-primary': store.chosen.includes(data.nodeId) },
      { 'run-live': data.run === 'running', 'run-done': data.run === 'succeeded' },
      { 'opacity-60': data.run === 'skipped' || data.run === 'canceled' },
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
    <!-- The live run's status of this step, as on the runs view (#232). -->
    <RunStatusChip v-if="data.run" :status="data.run" />
    <span v-if="summary" class="line-clamp-3 text-body-small text-on-surface-variant">
      {{ summary }}
    </span>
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
