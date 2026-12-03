<script setup lang="ts">
import { useI18n } from 'vue-i18n';

const { t } = useI18n();
</script>

<template>
  <h1>{{ t('notFound.title') }}</h1>
  <p>{{ t('notFound.message') }}</p>
  <RouterLink to="/">{{ t('notFound.backHome') }}</RouterLink>
</template>
