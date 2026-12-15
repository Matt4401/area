<script setup lang="ts">
import { AreaButton, AreaSwitch } from '@area/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { api, ApiError, unwrap } from '../api/client';

const { t, locale } = useI18n();
const queryClient = useQueryClient();

const workflows = useQuery({
  queryKey: ['workflows'],
  queryFn: () => unwrap(api.GET('/api/workflows')),
});

const setEnabled = useMutation({
  mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
    unwrap(api.PATCH('/api/workflows/{id}', { params: { path: { id } }, body: { enabled } })),
  onSettled: () => queryClient.invalidateQueries({ queryKey: ['workflows'] }),
});

const toggleError = computed(() => {
  const error = setEnabled.error.value;
  if (!error) return undefined;
  return error instanceof ApiError && error.code === 'workflow_invalid'
    ? t('workflows.toggleError.invalid')
    : t('workflows.toggleError.generic');
});

const formatDate = (iso: string): string =>
  new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );

const busy = (id: string): boolean =>
  setEnabled.isPending.value && setEnabled.variables.value?.id === id;
</script>

<template>
  <p
    v-if="workflows.isPending.value"
    role="status"
    class="pt-2 text-body-large text-on-surface-variant"
  >
    {{ t('workflows.loading') }}
  </p>

  <div
    v-else-if="workflows.isError.value"
    role="alert"
    class="flex flex-col items-start gap-3 pt-2"
  >
    <p class="text-body-large text-error">{{ t('workflows.loadError') }}</p>
    <AreaButton variant="tonal" @click="workflows.refetch()">{{ t('common.retry') }}</AreaButton>
  </div>

  <div v-else-if="!workflows.data.value?.length" class="flex flex-col items-start gap-3 pt-2">
    <p class="text-body-large text-on-surface-variant">{{ t('workflows.empty') }}</p>
    <RouterLink
      :to="{ name: 'workflow-new' }"
      class="state-layer inline-flex h-10 items-center rounded-full bg-primary px-6 text-label-large text-on-primary"
    >
      {{ t('workflows.createFirst') }}
    </RouterLink>
  </div>

  <template v-else>
    <p
      v-if="toggleError"
      role="alert"
      class="mb-3 rounded-medium bg-error-container px-4 py-3 text-body-medium text-on-error-container"
    >
      {{ toggleError }}
    </p>
    <ul class="overflow-hidden rounded-extra-large bg-surface-container-low">
      <li
        v-for="workflow in workflows.data.value"
        :key="workflow.id"
        class="flex items-center justify-between gap-4 border-b border-outline-variant px-4 py-3.5 last:border-b-0 min-[840px]:px-6"
      >
        <div class="min-w-0">
          <RouterLink
            :to="{ name: 'workflow', params: { id: workflow.id } }"
            class="block truncate text-body-large text-on-surface hover:underline"
          >
            {{ workflow.name }}
          </RouterLink>
          <p class="text-body-medium text-on-surface-variant">
            <span v-if="workflow.status === 'draft'">{{ t('workflows.draft') }} · </span>
            {{ t('workflows.updated', { date: formatDate(workflow.updatedAt) }) }}
          </p>
        </div>
        <AreaSwitch
          hide-label
          :label="t('workflows.enable', { name: workflow.name })"
          :model-value="workflow.enabled"
          :disabled="workflow.status === 'draft' || busy(workflow.id)"
          @update:model-value="
            (enabled: boolean) => setEnabled.mutate({ id: workflow.id, enabled })
          "
        />
      </li>
    </ul>
  </template>
</template>
