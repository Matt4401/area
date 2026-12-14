<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import LanguageSwitcher from './components/LanguageSwitcher.vue';

const { t } = useI18n();
</script>

<template>
  <a
    href="#main"
    class="sr-only rounded-small bg-primary px-3 py-2 text-on-primary focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
  >
    {{ t('app.skipToContent') }}
  </a>
  <div class="flex min-h-dvh flex-col">
    <header class="flex items-center justify-between border-b border-outline-variant px-6 py-4">
      <RouterLink to="/" class="text-title-large-emphasized">{{ t('app.name') }}</RouterLink>
      <LanguageSwitcher />
    </header>
    <main id="main" tabindex="-1" class="flex flex-1 flex-col items-center justify-center p-6">
      <RouterView />
    </main>
  </div>
</template>
