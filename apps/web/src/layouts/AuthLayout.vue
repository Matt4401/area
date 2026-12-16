<script setup lang="ts">
import LanguageSwitcher from '../components/LanguageSwitcher.vue';

/** Frame of the signed-out screens (#129, mock in mocks/auth): a card on wide windows. */
const { title } = defineProps<{ title: string }>();
</script>

<template>
  <div class="flex min-h-dvh flex-col bg-surface text-on-surface">
    <header class="flex justify-end p-4">
      <LanguageSwitcher />
    </header>
    <main
      id="main"
      tabindex="-1"
      class="flex flex-1 items-start justify-center px-6 pb-10 outline-none min-[840px]:items-center"
    >
      <div
        class="flex w-full max-w-100 flex-col gap-4 min-[840px]:rounded-extra-large min-[840px]:bg-surface-container-low min-[840px]:p-8"
      >
        <img src="/favicon.svg" alt="" class="size-12" />
        <h1 class="text-headline-small">{{ title }}</h1>
        <slot />
      </div>
    </main>
  </div>
</template>
