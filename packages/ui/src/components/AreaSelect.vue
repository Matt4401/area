<script setup lang="ts">
import {
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport,
} from 'reka-ui';
import { useId } from 'vue';
import AreaIcon from './AreaIcon.vue';
import type { AreaOption } from './types';

const {
  label,
  options,
  placeholder = '',
  disabled = false,
} = defineProps<{
  label: string;
  options: AreaOption[];
  placeholder?: string;
  disabled?: boolean;
}>();
const model = defineModel<string>();
const id = useId();
</script>

<template>
  <div class="flex flex-col gap-1" :class="{ 'opacity-38': disabled }">
    <label :for="id" class="text-body-small text-on-surface-variant">{{ label }}</label>
    <SelectRoot v-model="model" :disabled="disabled">
      <SelectTrigger
        :id="id"
        class="flex h-14 cursor-pointer items-center justify-between gap-2 rounded-extra-small border border-outline px-4 text-left text-body-large text-on-surface outline-none focus-visible:border-2 focus-visible:border-primary focus-visible:px-[15px] data-placeholder:text-on-surface-variant"
      >
        <SelectValue :placeholder="placeholder" />
        <AreaIcon name="arrowDropDown" class="text-on-surface-variant" />
      </SelectTrigger>
      <SelectPortal>
        <SelectContent
          position="popper"
          :side-offset="4"
          class="animate-pop z-50 max-h-80 min-w-(--reka-select-trigger-width) origin-(--reka-select-content-transform-origin) overflow-hidden rounded-extra-small bg-surface-container py-2 text-on-surface shadow-md"
        >
          <SelectViewport>
            <SelectItem
              v-for="option in options"
              :key="option.value"
              :value="option.value"
              :disabled="option.disabled"
              class="flex h-12 cursor-pointer items-center justify-between gap-3 px-3 text-body-large outline-none select-none data-disabled:opacity-38 data-highlighted:bg-on-surface/10 data-[state=checked]:bg-secondary-container data-[state=checked]:text-on-secondary-container"
            >
              <SelectItemText>{{ option.label }}</SelectItemText>
              <SelectItemIndicator>
                <AreaIcon name="check" :size="20" />
              </SelectItemIndicator>
            </SelectItem>
          </SelectViewport>
        </SelectContent>
      </SelectPortal>
    </SelectRoot>
  </div>
</template>
