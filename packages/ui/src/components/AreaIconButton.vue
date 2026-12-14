<script setup lang="ts">
import type { IconName } from '../icons';
import AreaIcon from './AreaIcon.vue';

/**
 * M3 standard icon button: a 40px round target with one icon. `label` is its
 * accessible name and its tooltip, so the icon never stands alone.
 * `tone="inherit"` takes the colour of its container (a banner, a snackbar).
 */
const {
  icon,
  label,
  type = 'button',
  disabled = false,
  tone = 'standard',
} = defineProps<{
  icon: IconName;
  label: string;
  type?: 'button' | 'submit' | 'reset';
  disabled?: boolean;
  tone?: 'standard' | 'inherit';
}>();
</script>

<template>
  <button
    :type="type"
    :disabled="disabled"
    :aria-label="label"
    :title="label"
    class="state-layer grid size-10 shrink-0 cursor-pointer place-items-center rounded-full disabled:cursor-not-allowed disabled:opacity-38"
    :class="{ 'text-on-surface-variant': tone === 'standard' }"
  >
    <AreaIcon :name="icon" />
  </button>
</template>
