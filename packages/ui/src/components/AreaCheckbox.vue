<script setup lang="ts">
import { CheckboxIndicator, CheckboxRoot } from 'reka-ui';
import { useId } from 'vue';
import AreaIcon from './AreaIcon.vue';

const { label, disabled = false } = defineProps<{ label: string; disabled?: boolean }>();
const model = defineModel<boolean | 'indeterminate'>({ default: false });
const id = useId();
</script>

<template>
  <div class="inline-flex items-center gap-3" :class="{ 'opacity-38': disabled }">
    <CheckboxRoot
      :id="id"
      v-model="model"
      :disabled="disabled"
      class="state-layer grid size-[18px] cursor-pointer place-items-center rounded-[2px] border-2 border-on-surface-variant text-on-primary motion-effects-fast transition-colors data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary"
    >
      <CheckboxIndicator>
        <AreaIcon :name="model === 'indeterminate' ? 'remove' : 'check'" :size="14" />
      </CheckboxIndicator>
    </CheckboxRoot>
    <label :for="id" class="cursor-pointer text-body-large text-on-surface">{{ label }}</label>
  </div>
</template>
