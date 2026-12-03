<script setup lang="ts">
import { useI18n } from 'vue-i18n';

const { t } = useI18n();
</script>

<template>
  <h1 class="text-3xl font-bold">{{ t('notFound.title') }}</h1>
  <p class="mt-2 text-ink-muted">{{ t('notFound.message') }}</p>
  <RouterLink
    to="/"
    class="mt-6 rounded bg-accent px-4 py-2 font-medium text-accent-ink hover:opacity-90"
  >
    {{ t('notFound.backHome') }}
  </RouterLink>
</template>
