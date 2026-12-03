<script setup lang="ts">
import { useId } from 'vue';
import { useI18n } from 'vue-i18n';
import { LOCALE_NAMES, SUPPORTED_LOCALES } from '../i18n';

const { t, locale } = useI18n();
const id = useId();
</script>

<template>
  <div>
    <label :for="id">{{ t('language.label') }}</label>
    <select :id="id" v-model="locale">
      <option v-for="code in SUPPORTED_LOCALES" :key="code" :value="code" :lang="code">
        {{ LOCALE_NAMES[code] }}
      </option>
    </select>
  </div>
</template>
