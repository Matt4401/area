<script setup lang="ts">
import {
  ComboboxAnchor,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxPortal,
  ComboboxRoot,
  ComboboxTrigger,
  ComboboxViewport,
} from 'reka-ui';
import { useId } from 'vue';
import AreaIcon from './AreaIcon.vue';
import type { AreaOption } from './types';

/**
 * Searchable single choice. Base of the key-path picker: the list filters as
 * the user types, and the keyboard moves through it (WAI-ARIA combobox).
 */
const {
  label,
  options,
  emptyText,
  toggleLabel,
  placeholder = '',
  disabled = false,
} = defineProps<{
  label: string;
  options: AreaOption[];
  /** Shown when no option matches the search, e.g. t('combobox.empty'). */
  emptyText: string;
  /** Accessible name of the open/close button, e.g. t('combobox.toggle'). */
  toggleLabel: string;
  placeholder?: string;
  disabled?: boolean;
}>();
const model = defineModel<string>();
const id = useId();

const labelOf = (value: unknown): string => options.find((o) => o.value === value)?.label ?? '';
</script>

<template>
  <div class="flex flex-col gap-1" :class="{ 'opacity-38': disabled }">
    <label :for="id" class="text-body-small text-on-surface-variant">{{ label }}</label>
    <ComboboxRoot v-model="model" :disabled="disabled" open-on-focus>
      <ComboboxAnchor
        class="flex h-14 items-center gap-2 rounded-extra-small border border-outline pr-2 pl-4 focus-within:border-2 focus-within:border-primary focus-within:pl-[15px]"
      >
        <ComboboxInput
          :id="id"
          :placeholder="placeholder"
          :display-value="labelOf"
          class="h-full min-w-0 flex-1 bg-transparent text-body-large text-on-surface outline-none placeholder:text-on-surface-variant"
        />
        <ComboboxTrigger
          :aria-label="toggleLabel"
          class="state-layer grid size-10 cursor-pointer place-items-center rounded-full text-on-surface-variant"
        >
          <AreaIcon name="arrowDropDown" />
        </ComboboxTrigger>
      </ComboboxAnchor>
      <ComboboxPortal>
        <ComboboxContent
          position="popper"
          :side-offset="4"
          class="animate-pop z-50 max-h-80 min-w-(--reka-combobox-trigger-width) origin-(--reka-combobox-content-transform-origin) overflow-y-auto rounded-extra-small bg-surface-container py-2 text-on-surface shadow-md"
        >
          <ComboboxViewport>
            <ComboboxEmpty class="px-3 py-3 text-body-medium text-on-surface-variant">
              {{ emptyText }}
            </ComboboxEmpty>
            <ComboboxItem
              v-for="option in options"
              :key="option.value"
              :value="option.value"
              :text-value="option.label"
              :disabled="option.disabled"
              class="flex h-12 cursor-pointer items-center justify-between gap-3 px-3 text-body-large outline-none select-none data-disabled:opacity-38 data-highlighted:bg-on-surface/10 data-[state=checked]:bg-secondary-container data-[state=checked]:text-on-secondary-container"
            >
              <span>{{ option.label }}</span>
              <ComboboxItemIndicator>
                <AreaIcon name="check" :size="20" />
              </ComboboxItemIndicator>
            </ComboboxItem>
          </ComboboxViewport>
        </ComboboxContent>
      </ComboboxPortal>
    </ComboboxRoot>
  </div>
</template>
