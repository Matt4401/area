<script setup lang="ts">
import { icons, type IconName } from '../icons';

/** Decorative by default; pass `label` when the icon alone carries meaning. */
const {
  name,
  label = undefined,
  size = 24,
} = defineProps<{
  name: IconName;
  label?: string;
  size?: number;
}>();
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 -960 960 960"
    fill="currentColor"
    :role="label ? 'img' : undefined"
    :aria-label="label"
    :aria-hidden="label ? undefined : 'true'"
    focusable="false"
    class="shrink-0"
  >
    <path :d="icons[name]" />
  </svg>
</template>
