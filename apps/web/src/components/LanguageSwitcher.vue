<script setup lang="ts">
import { useId } from 'vue';
import { useI18n } from 'vue-i18n';
import { LOCALE_NAMES, SUPPORTED_LOCALES } from '../i18n';

const { t, locale } = useI18n();
const id = useId();
</script>

<template>
  <div class="flex items-center gap-2 text-sm">
    <label :for="id" class="text-ink-muted">{{ t('language.label') }}</label>
    <select
      :id="id"
      v-model="locale"
      class="rounded border border-ink-muted bg-surface px-2 py-1 text-ink"
    >
      <option v-for="code in SUPPORTED_LOCALES" :key="code" :value="code" :lang="code">
        {{ LOCALE_NAMES[code] }}
      </option>
    </select>
  </div>
</template>
