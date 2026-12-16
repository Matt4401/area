<script setup lang="ts">
import type { RerunRequest } from '@area/contracts';
import { AreaButton, AreaCheckbox, AreaDialog } from '@area/ui';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ApiError } from '../api/client';
import { useRerun } from '../api/runs';

/**
 * Starts the next attempt of a run (#229, #232). Re-run failed is the default, since it never
 * repeats what worked; re-run all warns that it does.
 */
const {
  workflowId,
  runId,
  failedName = undefined,
  canRerunFailed,
  currentVersion = undefined,
  runVersion,
} = defineProps<{
  workflowId: string;
  runId: string;
  /** The failed node, as the canvas names it; undefined when nothing failed. */
  failedName?: string;
  canRerunFailed: boolean;
  /** The workflow's current version, offered by `useCurrentVersion` when it differs. */
  currentVersion?: number;
  runVersion: number;
}>();
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{ started: [attempt: number] }>();

const { t } = useI18n();
const rerun = useRerun(() => workflowId);
const mode = ref<RerunRequest['mode']>('failed');
const useCurrentVersion = ref(false);
const debug = ref(false);
watch(open, (now) => {
  if (!now) return;
  mode.value = canRerunFailed ? 'failed' : 'all';
  useCurrentVersion.value = false;
  debug.value = false;
  rerun.reset();
});
watch(mode, (now) => {
  if (now === 'failed') useCurrentVersion.value = false;
});

const newerVersion = computed(() => currentVersion !== undefined && currentVersion !== runVersion);
const refusal = computed(() => {
  const error = rerun.error.value;
  if (!error) return undefined;
  const known = [
    'run_running',
    'run_nothing_failed',
    'run_payload_unavailable',
    'workflow_not_runnable',
  ];
  return error instanceof ApiError && known.includes(error.code)
    ? t(`runs.rerun.refused.${error.code}`)
    : t('runs.rerun.refused.generic');
});

function start() {
  rerun.mutate(
    {
      runId,
      body: {
        mode: mode.value,
        useCurrentVersion: mode.value === 'all' && useCurrentVersion.value,
        debug: debug.value,
      },
    },
    {
      // A refusal stays in the dialog (`refusal`), so the user reads why.
      onSuccess: ({ attempt }) => {
        open.value = false;
        emit('started', attempt);
      },
    },
  );
}
</script>

<template>
  <AreaDialog
    v-model:open="open"
    :title="t('runs.rerun.title')"
    :close-label="t('runs.rerun.cancel')"
  >
    <fieldset class="flex flex-col gap-3">
      <legend class="sr-only">{{ t('runs.rerun.what') }}</legend>
      <label
        class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5"
        :class="{ 'opacity-38': !canRerunFailed }"
      >
        <input
          v-model="mode"
          type="radio"
          name="rerun-mode"
          value="failed"
          :disabled="!canRerunFailed"
          class="mt-1 size-4 accent-primary"
        />
        <span class="text-title-small text-on-surface">{{ t('runs.rerun.failed') }}</span>
        <span class="col-start-2 text-body-small">
          {{
            !canRerunFailed
              ? t('runs.rerun.failedUnavailable')
              : failedName
                ? t('runs.rerun.failedHint', { name: failedName })
                : t('runs.rerun.failedHintGeneric')
          }}
        </span>
      </label>
      <label class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        <input
          v-model="mode"
          type="radio"
          name="rerun-mode"
          value="all"
          class="mt-1 size-4 accent-primary"
        />
        <span class="text-title-small text-on-surface">{{ t('runs.rerun.all') }}</span>
        <span class="col-start-2 text-body-small">{{ t('runs.rerun.allHint') }}</span>
      </label>
    </fieldset>
    <p
      v-if="mode === 'all'"
      role="note"
      class="rounded-small bg-tertiary-container px-3 py-2 text-body-medium text-on-tertiary-container"
    >
      {{ t('runs.rerun.allWarning') }}
    </p>
    <div class="flex flex-col gap-2">
      <AreaCheckbox
        v-if="newerVersion"
        v-model="useCurrentVersion"
        :disabled="mode !== 'all'"
        :label="t('runs.rerun.currentVersion', { current: currentVersion, run: runVersion })"
      />
      <AreaCheckbox v-model="debug" :label="t('runs.rerun.debug')" />
      <p class="text-body-small">{{ t('runs.rerun.debugHint') }}</p>
    </div>
    <p v-if="refusal" role="alert" class="text-body-medium text-error">{{ refusal }}</p>
    <template #actions>
      <AreaButton variant="text" @click="open = false">{{ t('runs.rerun.cancel') }}</AreaButton>
      <AreaButton :disabled="rerun.isPending.value" @click="start">
        {{ mode === 'all' ? t('runs.rerun.startAll') : t('runs.rerun.startFailed') }}
      </AreaButton>
    </template>
  </AreaDialog>
</template>
