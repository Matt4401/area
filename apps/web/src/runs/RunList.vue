<script setup lang="ts">
import type { RunStatus } from '@area/contracts';
import { AreaButton } from '@area/ui';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRuns } from '../api/runs';
import { useCatalogue } from '../builder/catalogue';
import { formatDateTime } from './format';
import RunStatusChip from './RunStatusChip.vue';

/** The runs of a workflow, newest first, with a status filter (#232). */
const { workflowId, selected = undefined } = defineProps<{
  workflowId: string;
  selected?: string;
}>();
const emit = defineEmits<{ select: [runId: string] }>();

const { t, locale } = useI18n();
const { nodes } = useCatalogue();
const filter = ref<RunStatus | undefined>();
const runs = useRuns(
  () => workflowId,
  () => filter.value,
);
const items = computed(() => runs.data.value?.pages.flatMap((page) => page.items) ?? []);
/**
 * Opens the newest run when none is chosen yet, and follows a new run as it starts while the
 * newest one is shown. A run picked further down the list stays shown.
 */
let newest: string | undefined;
watch(items, (list) => {
  const first = list[0]?.id;
  if (first && first !== selected && (!selected || selected === newest)) emit('select', first);
  newest = first;
});
const filters: (RunStatus | undefined)[] = [undefined, 'failed', 'running', 'succeeded'];
const actionLabel = (ref: string) => nodes.value.get(ref)?.label ?? ref;
</script>

<template>
  <section
    class="flex w-72 shrink-0 flex-col gap-3 overflow-y-auto border-r border-outline-variant bg-surface-container-low p-3"
    :aria-label="t('runs.list.title')"
  >
    <h2 class="px-1 text-title-small">{{ t('runs.list.title') }}</h2>
    <div class="flex flex-wrap gap-1.5" role="group" :aria-label="t('runs.list.filter')">
      <button
        v-for="status in filters"
        :key="status ?? 'all'"
        type="button"
        class="state-layer rounded-small border px-3 py-1 text-label-large"
        :class="
          filter === status
            ? 'border-transparent bg-secondary-container text-on-secondary-container'
            : 'border-outline text-on-surface-variant'
        "
        :aria-pressed="filter === status"
        @click="filter = status"
      >
        {{ status ? t(`runs.status.${status}`) : t('runs.list.all') }}
      </button>
    </div>

    <p v-if="runs.isError.value" role="alert" class="px-1 text-body-medium text-error">
      {{ t('runs.list.error') }}
    </p>
    <p v-else-if="runs.isSuccess.value && !items.length" class="px-1 text-body-medium">
      {{ filter ? t('runs.list.noneWithStatus') : t('runs.list.none') }}
    </p>
    <ul class="flex flex-col gap-1.5">
      <li v-for="run in items" :key="run.id">
        <button
          type="button"
          class="state-layer flex w-full flex-col items-start gap-1 rounded-medium border bg-surface px-3 py-2.5 text-left"
          :class="run.id === selected ? 'border-primary' : 'border-transparent'"
          :aria-current="run.id === selected ? 'true' : undefined"
          @click="emit('select', run.id)"
        >
          <RunStatusChip :status="run.status" />
          <span class="text-body-medium">{{ actionLabel(run.trigger.action) }}</span>
          <span class="text-body-small text-on-surface-variant">
            {{ formatDateTime(run.startedAt, locale) }} ·
            {{ t('runs.list.attempt', { n: run.attempt }) }}
          </span>
          <code v-if="run.errorCode" class="text-body-small text-error">{{ run.errorCode }}</code>
        </button>
      </li>
    </ul>
    <AreaButton
      v-if="runs.hasNextPage.value"
      variant="outlined"
      :disabled="runs.isFetchingNextPage.value"
      @click="runs.fetchNextPage()"
    >
      {{ t('runs.list.older') }}
    </AreaButton>
  </section>
</template>
