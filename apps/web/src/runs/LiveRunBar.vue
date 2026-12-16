<script setup lang="ts">
import type { RunDetail } from '@area/contracts';
import { AreaIconButton } from '@area/ui';
import { useI18n } from 'vue-i18n';
import RunProgress from './RunProgress.vue';
import RunStatusChip from './RunStatusChip.vue';

/** The run going on in the Builder: where it is, then how it ended, with a link to inspect it. */
const { workflowId, run } = defineProps<{ workflowId: string; run: RunDetail }>();
const emit = defineEmits<{ dismiss: [] }>();
const { t } = useI18n();
</script>

<template>
  <section
    :aria-label="t('runs.live.title')"
    class="flex flex-wrap items-center gap-3 border-b border-outline-variant bg-surface-container-low px-4 py-2"
  >
    <RunStatusChip :status="run.status" />
    <RunProgress :run="run" />
    <span class="flex-1" />
    <RouterLink
      :to="{ name: 'workflow-runs', params: { id: workflowId }, query: { run: run.id } }"
      class="state-layer rounded-full px-3 py-1.5 text-label-large text-primary"
    >
      {{ t('runs.live.open') }}
    </RouterLink>
    <AreaIconButton
      v-if="run.status !== 'running'"
      icon="close"
      :label="t('runs.live.dismiss')"
      @click="emit('dismiss')"
    />
  </section>
</template>
