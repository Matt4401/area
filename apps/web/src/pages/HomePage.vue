<script setup lang="ts">
import { useI18n } from 'vue-i18n';

const { t } = useI18n();
</script>

<template>
  <h1 class="text-5xl font-extrabold tracking-tight">{{ t('app.name') }}</h1>
  <p class="mt-4 text-lg text-ink-muted">{{ t('home.comingSoon') }}</p>
</template>
