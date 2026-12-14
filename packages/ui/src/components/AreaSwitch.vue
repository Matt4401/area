<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui';
import { useId } from 'vue';
import AreaIcon from './AreaIcon.vue';

const {
  label,
  disabled = false,
  hideLabel = false,
} = defineProps<{
  label: string;
  disabled?: boolean;
  /** Keeps the label for screen readers only, when the context already shows what it toggles. */
  hideLabel?: boolean;
}>();
const model = defineModel<boolean>({ default: false });
const id = useId();
</script>

<template>
  <div class="inline-flex items-center gap-4" :class="{ 'opacity-38': disabled }">
    <label
      :for="id"
      class="cursor-pointer text-body-large text-on-surface"
      :class="{ 'sr-only': hideLabel }"
    >
      {{ label }}
    </label>
    <SwitchRoot
      :id="id"
      v-model="model"
      :disabled="disabled"
      class="group inline-flex h-8 w-13 shrink-0 cursor-pointer items-center rounded-full border-2 border-outline bg-surface-container-highest px-[2px] motion-effects-default transition-colors data-[state=checked]:border-primary data-[state=checked]:bg-primary"
    >
      <SwitchThumb
        class="grid size-4 place-items-center rounded-full bg-outline text-primary-container motion-spatial-fast transition-[translate,width,height,background-color] group-active:size-7 data-[state=checked]:size-6 data-[state=checked]:translate-x-[22px] data-[state=checked]:bg-on-primary data-[state=checked]:text-on-primary-container"
      >
        <AreaIcon v-if="model" name="check" :size="16" />
      </SwitchThumb>
    </SwitchRoot>
  </div>
</template>
