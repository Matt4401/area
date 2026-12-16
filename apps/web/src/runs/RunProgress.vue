<script setup lang="ts">
import type { RunDetail } from '@area/contracts';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { between, formatDuration } from './format';
import { progressOf, useNodeName, useNow } from './live';

/** Where a running run is: its step in words, a bar of the steps over, and the time so far. */
const { run } = defineProps<{ run: RunDetail }>();

const { t, locale } = useI18n();
const nameOf = useNodeName();
const progress = computed(() => progressOf(run));
const running = computed(() => run.status === 'running');
const now = useNow(running);
/** Whole seconds while it runs, so the text does not flicker. */
const elapsed = computed(() => {
  const end = running.value ? new Date(now.value).toISOString() : run.finishedAt;
  const ms = between(run.startedAt, end);
  return ms === null
    ? ''
    : formatDuration(running.value ? Math.floor(ms / 1_000) * 1_000 : ms, locale.value);
});
const step = computed(() => {
  const { done, total, current } = progress.value;
  if (!current) return '';
  const name = nameOf(run.graph, current.nodeId);
  const n = Math.min(done + 1, total);
  return current.status === 'running'
    ? t('runs.live.step', { n, total, name })
    : t('runs.live.waiting', { n, total, name });
});
</script>

<template>
  <span class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-body-medium">
    <!-- Announced when the step changes, not every second. -->
    <span role="status" class="min-w-0 truncate">{{ step }}</span>
    <span
      role="progressbar"
      :aria-label="t('runs.live.progress')"
      :aria-valuenow="progress.done"
      aria-valuemin="0"
      :aria-valuemax="progress.total"
      class="relative h-1.5 w-28 overflow-hidden rounded-full bg-surface-container-highest"
    >
      <span
        class="absolute inset-y-0 left-0 rounded-full bg-primary transition-[width] motion-effects-default"
        :style="{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }"
      />
    </span>
    <span class="text-body-small text-on-surface-variant tabular-nums">
      {{ running ? t('runs.live.elapsed', { time: elapsed }) : elapsed }}
    </span>
  </span>
</template>
