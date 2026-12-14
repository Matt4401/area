<script setup lang="ts">
import { useI18n } from 'vue-i18n';

const { t } = useI18n();
</script>

<template>
  <h1 class="text-display-medium-emphasized">{{ t('app.name') }}</h1>
  <p class="mt-4 text-title-large text-on-surface-variant">{{ t('home.comingSoon') }}</p>
</template>
