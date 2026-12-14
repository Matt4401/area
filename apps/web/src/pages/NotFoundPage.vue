<script setup lang="ts">
import { useI18n } from 'vue-i18n';

const { t } = useI18n();
</script>

<template>
  <main
    id="main"
    tabindex="-1"
    class="flex min-h-dvh flex-col items-center justify-center bg-surface p-6 text-on-surface outline-none"
  >
    <h1 class="text-headline-large-emphasized">{{ t('notFound.title') }}</h1>
    <p class="mt-2 text-body-large text-on-surface-variant">{{ t('notFound.message') }}</p>
    <RouterLink
      to="/"
      class="state-layer mt-6 inline-flex h-10 items-center rounded-full bg-primary px-6 text-label-large text-on-primary"
    >
      {{ t('notFound.backHome') }}
    </RouterLink>
  </main>
</template>
