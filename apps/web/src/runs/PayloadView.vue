<script setup lang="ts">
import type { Payload } from '@area/contracts';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { formatDateTime } from './format';

/**
 * A stored input or output. Shown as text only (never HTML, never a link): it is third-party
 * data. A truncated value keeps only its size, and a purged one says when it went (#300).
 */
const { payload, purgedAt, empty } = defineProps<{
  payload: Payload | null;
  purgedAt: string | null;
  /** What a value never stored means here, e.g. "No output: this step did not succeed". */
  empty: string;
}>();
const { t, locale } = useI18n();

const text = computed(() =>
  payload && !payload.truncated ? JSON.stringify(payload.value, null, 2) : '',
);
</script>

<template>
  <p
    v-if="!payload && purgedAt"
    class="rounded-small bg-surface-container-highest px-3 py-2 text-body-medium"
  >
    {{ t('runs.inspector.purged', { date: formatDateTime(purgedAt, locale) }) }}
  </p>
  <p
    v-else-if="!payload"
    class="rounded-small bg-surface-container-highest px-3 py-2 text-body-medium"
  >
    {{ empty }}
  </p>
  <p
    v-else-if="payload.truncated"
    class="rounded-small bg-surface-container-highest px-3 py-2 text-body-medium"
  >
    {{ t('runs.inspector.truncated', { size: Math.ceil(payload.sizeBytes / 1024) }) }}
  </p>
  <pre
    v-else
    class="max-h-96 overflow-auto rounded-small border border-outline-variant bg-surface px-3 py-2 text-body-small break-words whitespace-pre-wrap"
    >{{ text }}</pre>
</template>
