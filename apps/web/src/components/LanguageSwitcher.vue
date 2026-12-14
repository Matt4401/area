<script setup lang="ts">
import { useId } from 'vue';
import { useI18n } from 'vue-i18n';
import { LOCALE_NAMES, SUPPORTED_LOCALES } from '../i18n';

const { t, locale } = useI18n();
const id = useId();
</script>

<template>
  <div class="flex items-center gap-2 text-body-medium">
    <label :for="id" class="text-on-surface-variant">{{ t('language.label') }}</label>
    <select
      :id="id"
      v-model="locale"
      class="rounded-small border border-outline bg-surface px-2 py-1 text-on-surface"
    >
      <option v-for="code in SUPPORTED_LOCALES" :key="code" :value="code" :lang="code">
        {{ LOCALE_NAMES[code] }}
      </option>
    </select>
  </div>
</template>
