<script setup lang="ts">
/**
 * M3 Expressive common button. The shape morphs from round to square on press,
 * on the fast spatial spring (still under prefers-reduced-motion).
 */
const {
  variant = 'filled',
  type = 'button',
  disabled = false,
} = defineProps<{
  variant?: 'filled' | 'tonal' | 'outlined' | 'text';
  type?: 'button' | 'submit' | 'reset';
  disabled?: boolean;
}>();

const variants = {
  filled: 'bg-primary text-on-primary',
  tonal: 'bg-secondary-container text-on-secondary-container',
  outlined: 'border border-outline-variant text-on-surface-variant',
  text: 'text-primary',
} as const;
</script>

<template>
  <button
    :type="type"
    :disabled="disabled"
    class="state-layer inline-flex h-10 min-w-12 cursor-pointer items-center justify-center gap-2 rounded-full px-4 text-label-large motion-spatial-fast transition-[border-radius] active:rounded-small disabled:cursor-not-allowed disabled:opacity-38"
    :class="variants[variant]"
  >
    <slot />
  </button>
</template>
