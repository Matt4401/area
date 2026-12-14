<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import LanguageSwitcher from '../components/LanguageSwitcher.vue';

// Placeholder: the register / confirm / log in screens replace it in #129.
const { t } = useI18n();
</script>

<template>
  <main
    id="main"
    tabindex="-1"
    class="flex min-h-dvh flex-col items-center justify-center gap-4 bg-surface p-6 text-on-surface outline-none"
  >
    <h1 class="text-headline-large-emphasized">{{ t('login.title') }}</h1>
    <p class="text-body-large text-on-surface-variant">{{ t('login.comingSoon') }}</p>
    <LanguageSwitcher />
  </main>
</template>
