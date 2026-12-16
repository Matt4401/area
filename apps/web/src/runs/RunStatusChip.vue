<script setup lang="ts">
import type { NodeStatus, RunStatus } from '@area/contracts';
import { AreaIcon, type IconName } from '@area/ui';
import { useI18n } from 'vue-i18n';

/** A status as an icon and a word, never by colour alone (WCAG 1.4.1, #232). */
const { status } = defineProps<{ status: RunStatus | NodeStatus }>();
const { t } = useI18n();

const look: Record<RunStatus | NodeStatus, { icon: IconName; tone: string }> = {
  succeeded: { icon: 'check', tone: 'bg-primary-container text-on-primary-container' },
  failed: { icon: 'error', tone: 'bg-error-container text-on-error-container' },
  running: { icon: 'history', tone: 'bg-secondary-container text-on-secondary-container' },
  pending: { icon: 'history', tone: 'bg-surface-container-highest text-on-surface-variant' },
  skipped: { icon: 'callSplit', tone: 'bg-surface-container-highest text-on-surface-variant' },
  canceled: { icon: 'remove', tone: 'bg-surface-container-highest text-on-surface-variant' },
};
</script>

<template>
  <span
    class="inline-flex w-fit items-center gap-1 rounded-small px-2 py-0.5 text-label-medium"
    :class="look[status].tone"
  >
    <AreaIcon :name="look[status].icon" :size="16" />
    {{ t(`runs.status.${status}`) }}
  </span>
</template>
