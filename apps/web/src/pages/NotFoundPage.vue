<script setup lang="ts">
import { useI18n } from 'vue-i18n';

const { t } = useI18n();
</script>

<template>
  <h1 class="text-headline-large-emphasized">{{ t('notFound.title') }}</h1>
  <p class="mt-2 text-on-surface-variant">{{ t('notFound.message') }}</p>
  <RouterLink
    to="/"
    class="mt-6 rounded-small bg-primary px-4 py-2 font-medium text-on-primary hover:opacity-90"
  >
    {{ t('notFound.backHome') }}
  </RouterLink>
</template>
