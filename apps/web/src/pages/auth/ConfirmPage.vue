<script setup lang="ts">
import { AreaButton } from '@area/ui';
import { useMutation } from '@tanstack/vue-query';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { api, ApiError, unwrap } from '../../api/client';
import ResendConfirmation from '../../components/ResendConfirmation.vue';
import AuthLayout from '../../layouts/AuthLayout.vue';

/**
 * Opened from the confirmation mail. It confirms only on a button press, so a
 * mail scanner that opens the link confirms nothing (#125).
 */
const { t } = useI18n();
const route = useRoute();
const token = computed(() =>
  typeof route.query.token === 'string' ? route.query.token : undefined,
);

const confirm = useMutation({
  mutationFn: (value: string) => unwrap(api.POST('/api/auth/confirm', { body: { token: value } })),
});

/** `expired`, `invalid` (also a missing token), `failed` (anything else), or undefined. */
const problem = computed(() => {
  if (!token.value) return 'invalid';
  const error = confirm.error.value;
  if (!error) return undefined;
  if (error instanceof ApiError && error.code === 'confirmation_expired') return 'expired';
  if (error instanceof ApiError && error.code === 'confirmation_invalid') return 'invalid';
  return 'failed';
});

const title = computed(() => {
  if (confirm.isSuccess.value) return t('auth.confirm.doneTitle');
  if (problem.value === 'expired') return t('auth.confirm.expiredTitle');
  if (problem.value === 'invalid') return t('auth.confirm.invalidTitle');
  return t('auth.confirm.title');
});
</script>

<template>
  <AuthLayout :title="title">
    <template v-if="confirm.isSuccess.value">
      <p role="status" class="text-body-medium text-on-surface-variant">
        {{ t('auth.confirm.done') }}
      </p>
      <RouterLink
        :to="{ name: 'login' }"
        class="state-layer inline-flex h-10 items-center justify-center rounded-full bg-primary px-6 text-label-large text-on-primary"
      >
        {{ t('auth.login.submit') }}
      </RouterLink>
    </template>
    <template v-else-if="problem === 'expired' || problem === 'invalid'">
      <p role="alert" class="text-body-medium text-on-surface-variant">
        {{ t('auth.confirm.askEmail') }}
      </p>
      <ResendConfirmation variant="filled" />
    </template>
    <template v-else>
      <p class="text-body-medium text-on-surface-variant">{{ t('auth.confirm.body') }}</p>
      <p v-if="problem === 'failed'" role="alert" class="text-body-medium text-error">
        {{
          confirm.error.value instanceof ApiError && confirm.error.value.status === 429
            ? t('auth.errors.tooMany')
            : t('auth.errors.generic')
        }}
      </p>
      <AreaButton :disabled="confirm.isPending.value" @click="token && confirm.mutate(token)">
        {{ t('auth.confirm.submit') }}
      </AreaButton>
    </template>
  </AuthLayout>
</template>
