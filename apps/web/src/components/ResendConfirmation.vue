<script setup lang="ts">
import { resendConfirmationRequest } from '@area/contracts';
import { AreaButton, AreaTextField } from '@area/ui';
import { useMutation } from '@tanstack/vue-query';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { api, ApiError, unwrap } from '../api/client';

/**
 * Asks core for a new confirmation mail. Without a known address it asks for
 * one. Core answers the same whether or not the address exists.
 */
const { email: knownEmail = undefined, variant = 'text' } = defineProps<{
  email?: string;
  variant?: 'text' | 'outlined' | 'filled';
}>();

const { t } = useI18n();
const typed = ref('');
const fieldError = ref<string>();

const resend = useMutation({
  mutationFn: (email: string) => unwrap(api.POST('/api/auth/confirm/resend', { body: { email } })),
});

function submit() {
  const email = knownEmail ?? typed.value.trim();
  fieldError.value = resendConfirmationRequest.safeParse({ email }).success
    ? undefined
    : t('auth.fields.email.invalid');
  if (!fieldError.value) resend.mutate(email);
}
</script>

<template>
  <form class="flex flex-col items-stretch gap-3" novalidate @submit.prevent="submit">
    <AreaTextField
      v-if="!knownEmail"
      v-model="typed"
      type="email"
      autocomplete="email"
      required
      :label="t('auth.fields.email.label')"
      :error="fieldError"
    />
    <AreaButton type="submit" :variant="variant" :disabled="resend.isPending.value">
      {{ t('auth.resend.action') }}
    </AreaButton>
    <p v-if="resend.isSuccess.value" role="status" class="text-body-medium text-on-surface-variant">
      {{ t('auth.resend.sent') }}
    </p>
    <p v-else-if="resend.isError.value" role="alert" class="text-body-medium text-error">
      {{
        resend.error.value instanceof ApiError && resend.error.value.status === 429
          ? t('auth.errors.tooMany')
          : t('auth.errors.generic')
      }}
    </p>
  </form>
</template>
