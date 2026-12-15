<script setup lang="ts">
import { messages, type Messages } from './messages';

defineSlots<{ default(props: { t: Messages }): unknown }>();

const cells = (['light', 'dark'] as const).flatMap((theme) =>
  (['en', 'fr'] as const).map((locale) => ({ theme, locale })),
);
</script>

<template>
  <div class="grid gap-4 p-4 md:grid-cols-2">
    <section
      v-for="{ theme, locale } in cells"
      :key="`${theme}-${locale}`"
      :data-area-theme="theme"
      :lang="locale"
      class="flex flex-col items-start gap-4 rounded-large bg-surface p-6 font-sans text-on-surface"
    >
      <p class="text-label-medium text-on-surface-variant">
        {{ theme }} · {{ locale.toUpperCase() }}
      </p>
      <slot :t="messages[locale]" />
    </section>
  </div>
</template>
