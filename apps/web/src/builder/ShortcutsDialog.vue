<script setup lang="ts">
import { AreaDialog } from '@area/ui';
import { useI18n } from 'vue-i18n';

/** The keyboard shortcuts of the canvas (#251), opened with `?` or the top bar button. */
const open = defineModel<boolean>('open', { default: false });
const { t } = useI18n();

const SHORTCUTS = [
  ['Tab', 'tab'],
  ['← ↑ → ↓', 'arrows'],
  ['Enter', 'enter'],
  ['A', 'add'],
  ['L', 'link'],
  ['Delete', 'delete'],
  ['Escape', 'escape'],
  ['?', 'help'],
] as const;
</script>

<template>
  <AreaDialog
    v-model:open="open"
    :title="t('builder.keys.title')"
    :close-label="t('builder.keys.close')"
  >
    <dl class="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-2 text-body-medium">
      <template v-for="[key, what] in SHORTCUTS" :key="what">
        <dt>
          <kbd
            class="rounded-small border border-outline-variant bg-surface-container px-2 py-0.5 font-mono text-label-large text-on-surface"
          >
            {{ key }}
          </kbd>
        </dt>
        <dd>{{ t(`builder.keys.${what}`) }}</dd>
      </template>
    </dl>
  </AreaDialog>
</template>
