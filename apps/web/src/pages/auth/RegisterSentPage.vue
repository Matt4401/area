<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import ResendConfirmation from '../../components/ResendConfirmation.vue';
import AuthLayout from '../../layouts/AuthLayout.vue';

/** The address comes through history state, never the URL (it is personal data). */
const { t } = useI18n();
const state: unknown = useRouter().options.history.state;
const email =
  state && typeof state === 'object' && 'email' in state && typeof state.email === 'string'
    ? state.email
    : undefined;
</script>

<template>
  <AuthLayout :title="t('auth.sent.title')">
    <p class="text-body-medium text-on-surface-variant">
      {{ email ? t('auth.sent.body', { email }) : t('auth.sent.bodyNoEmail') }}
    </p>
    <ResendConfirmation :email="email" variant="outlined" />
    <RouterLink
      :to="{ name: 'login' }"
      class="state-layer inline-flex h-10 items-center self-start rounded-full px-3 text-label-large text-primary"
    >
      {{ t('auth.sent.toLogin') }}
    </RouterLink>
  </AuthLayout>
</template>
