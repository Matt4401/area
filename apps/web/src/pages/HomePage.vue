<script setup lang="ts">
import { useI18n } from 'vue-i18n';

const { t } = useI18n();
</script>

<template>
  <h1>{{ t('app.name') }}</h1>
  <p>{{ t('home.comingSoon') }}</p>
</template>
