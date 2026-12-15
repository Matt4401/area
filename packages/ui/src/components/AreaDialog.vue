<script setup lang="ts">
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from 'reka-ui';
import AreaIcon from './AreaIcon.vue';

/**
 * M3 basic dialog. Focus is trapped inside and returns to the trigger on close;
 * Escape and the close button dismiss it.
 */
const {
  title,
  closeLabel,
  description = undefined,
} = defineProps<{
  title: string;
  /** Accessible name of the close button, e.g. t('dialog.close'). */
  closeLabel: string;
  description?: string;
}>();
const open = defineModel<boolean>('open', { default: false });
/** Fired before focus moves into the dialog; `preventDefault()` it to focus another field. */
const emit = defineEmits<{ openAutoFocus: [event: Event] }>();
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogTrigger v-if="$slots.trigger" as-child>
      <slot name="trigger" />
    </DialogTrigger>
    <DialogPortal>
      <DialogOverlay class="animate-fade fixed inset-0 z-40 bg-scrim/32" />
      <DialogContent
        class="animate-pop fixed top-1/2 left-1/2 z-50 flex max-h-[85dvh] w-[min(560px,calc(100vw-48px))] -translate-1/2 flex-col gap-4 overflow-y-auto rounded-extra-large bg-surface-container-high p-6 text-on-surface-variant shadow-lg outline-none"
        @open-auto-focus="emit('openAutoFocus', $event)"
      >
        <div class="flex items-start justify-between gap-4">
          <DialogTitle class="text-headline-small text-on-surface">{{ title }}</DialogTitle>
          <DialogClose
            :aria-label="closeLabel"
            class="state-layer -mt-2 -mr-2 grid size-10 shrink-0 cursor-pointer place-items-center rounded-full"
          >
            <AreaIcon name="close" />
          </DialogClose>
        </div>
        <DialogDescription v-if="description" class="text-body-medium">
          {{ description }}
        </DialogDescription>
        <slot />
        <div v-if="$slots.actions" class="mt-2 flex justify-end gap-2">
          <slot name="actions" :close="() => (open = false)" />
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
