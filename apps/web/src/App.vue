<script setup lang="ts">
import { watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';

const { t } = useI18n();
const route = useRoute();

// The document title names the page, so screen readers announce it on navigation.
watchEffect(() => {
  const page = route.meta.titleKey ? t(route.meta.titleKey) : undefined;
  document.title = page ? `${page} · ${t('app.name')}` : t('app.name');
});
</script>

<template>
  <a
    href="#main"
    class="sr-only z-50 rounded-small bg-primary px-3 py-2 text-on-primary focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
  >
    {{ t('app.skipToContent') }}
  </a>
  <RouterView />
</template>
