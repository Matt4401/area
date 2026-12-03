<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import LanguageSwitcher from './components/LanguageSwitcher.vue';

const { t } = useI18n();
</script>

<template>
  <header>
    <RouterLink to="/">{{ t('app.name') }}</RouterLink>
    <LanguageSwitcher />
  </header>
  <main id="main">
    <RouterView />
  </main>
</template>
