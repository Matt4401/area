<script setup lang="ts">
import { AreaDialog } from '@area/ui';
import { useI18n } from 'vue-i18n';
import { SHORTCUTS } from './shortcuts';

/** The keyboard shortcuts of the canvas (#251, #252), opened with `?` or the top bar button. Cmd on a Mac. */
const open = defineModel<boolean>('open', { default: false });
const { t } = useI18n();
</script>

<template>
  <AreaDialog
    v-model:open="open"
    :title="t('builder.keys.title')"
    :close-label="t('builder.keys.close')"
  >
    <dl class="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-2 text-body-medium">
      <template v-for="{ keys, action } in SHORTCUTS" :key="action">
        <dt>
          <kbd
            class="rounded-small border border-outline-variant bg-surface-container px-2 py-0.5 font-mono text-label-large text-on-surface"
          >
            {{ keys }}
          </kbd>
        </dt>
        <dd>{{ t(`builder.keys.${action}`) }}</dd>
      </template>
    </dl>
  </AreaDialog>
</template>
