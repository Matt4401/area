<script setup lang="ts">
import { useI18n } from 'vue-i18n';

/** Edit or Runs of a saved workflow: two links, the current one marked (#232). */
const { workflowId, current } = defineProps<{ workflowId: string; current: 'edit' | 'runs' }>();
const { t } = useI18n();
const modes = [
  { id: 'edit', to: { name: 'workflow', params: { id: workflowId } } },
  { id: 'runs', to: { name: 'workflow-runs', params: { id: workflowId } } },
] as const;
</script>

<template>
  <nav
    :aria-label="t('runs.mode.label')"
    class="flex overflow-hidden rounded-full border border-outline"
  >
    <RouterLink
      v-for="mode in modes"
      :key="mode.id"
      :to="mode.to"
      :aria-current="current === mode.id ? 'page' : undefined"
      class="state-layer px-4 py-1.5 text-label-large"
      :class="current === mode.id ? 'bg-secondary-container text-on-secondary-container' : ''"
    >
      {{ t(`runs.mode.${mode.id}`) }}
    </RouterLink>
  </nav>
</template>
