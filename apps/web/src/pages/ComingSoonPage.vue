<script setup lang="ts">
import { useI18n } from 'vue-i18n';

const { t } = useI18n();
</script>

<template>
  <p class="pt-2 text-body-large text-on-surface-variant">{{ t('common.comingSoon') }}</p>
</template>
