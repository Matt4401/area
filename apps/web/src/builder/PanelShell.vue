<script setup lang="ts">
import { AreaIcon } from '@area/ui';
import { onMounted, useId, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

/**
 * The frame of a node's panel (#248): a side panel on wide windows, a bottom
 * sheet under 840px. Focus moves to its heading when it opens or shows another
 * node; Escape closes it.
 */
const { title, subtitle, focusKey } = defineProps<{
  title: string;
  subtitle: string;
  /** Changes when the panel shows another node: focus goes back to the heading. */
  focusKey: string;
}>();
const emit = defineEmits<{ close: [] }>();

const { t } = useI18n();
const uid = useId();
const heading = useTemplateRef<HTMLElement>('heading');
watch(
  () => focusKey,
  () => heading.value?.focus(),
  { flush: 'post' },
);
onMounted(() => heading.value?.focus());
</script>

<template>
  <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -- Escape from any field inside closes the panel -->
  <aside
    :aria-labelledby="`${uid}-title`"
    class="absolute inset-x-0 bottom-0 z-10 flex h-2/3 flex-col rounded-t-extra-large bg-surface-container-low shadow-lg min-[840px]:static min-[840px]:h-auto min-[840px]:w-[380px] min-[840px]:shrink-0 min-[840px]:rounded-none min-[840px]:border-l min-[840px]:border-outline-variant min-[840px]:shadow-none"
    @keydown.esc="emit('close')"
  >
    <div
      aria-hidden="true"
      class="mx-auto mt-2.5 h-1 w-8 rounded-full bg-outline min-[840px]:hidden"
    />
    <header class="flex items-center gap-3 border-b border-outline-variant p-4">
      <slot name="tile" />
      <div class="min-w-0 flex-1">
        <h2
          :id="`${uid}-title`"
          ref="heading"
          tabindex="-1"
          class="truncate text-title-medium text-on-surface outline-none"
        >
          {{ title }}
        </h2>
        <p class="text-body-small text-on-surface-variant">{{ subtitle }}</p>
      </div>
      <button
        type="button"
        class="state-layer grid size-10 place-items-center rounded-full text-on-surface-variant"
        :aria-label="t('builder.panel.close')"
        @click="emit('close')"
      >
        <AreaIcon name="close" />
      </button>
    </header>

    <div class="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
      <slot />
    </div>

    <footer class="flex justify-between gap-2 border-t border-outline-variant px-4 py-3">
      <slot name="footer" />
    </footer>
  </aside>
</template>
