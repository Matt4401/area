<script setup lang="ts">
import { computed, useId } from 'vue';
import AreaIcon from './AreaIcon.vue';

/** M3 outlined text field. The label is always visible above the value. */
const {
  label,
  type = 'text',
  supportingText = undefined,
  error = undefined,
  required = false,
  disabled = false,
  autocomplete = undefined,
  id = undefined,
  multiline = false,
  min = undefined,
  max = undefined,
  step = undefined,
} = defineProps<{
  label: string;
  type?: 'text' | 'email' | 'password' | 'url' | 'search' | 'tel' | 'number' | 'datetime-local';
  supportingText?: string;
  /** Error message; marks the field invalid and replaces the supporting text. */
  error?: string;
  required?: boolean;
  disabled?: boolean;
  autocomplete?: string;
  id?: string;
  /** A text area that grows with its content, for long text. Ignores `type`. */
  multiline?: boolean;
  /** Bounds of a `number` field. */
  min?: number;
  max?: number;
  step?: number | 'any';
}>();

const model = defineModel<string>({ default: '' });

const generatedId = useId();
const inputId = computed(() => id ?? generatedId);
const helpId = computed(() => `${inputId.value}-help`);
const help = computed(() => error ?? supportingText);
</script>

<template>
  <div class="flex flex-col gap-1">
    <label
      :for="inputId"
      class="text-body-small text-on-surface-variant"
      :class="{ 'text-error': error, 'opacity-38': disabled }"
    >
      {{ label }}<span v-if="required" aria-hidden="true"> *</span>
    </label>
    <div
      class="flex items-center gap-2 rounded-extra-small border px-4 motion-effects-fast transition-colors focus-within:border-2 focus-within:px-[15px]"
      :class="[
        error
          ? 'border-error focus-within:border-error'
          : 'border-outline focus-within:border-primary',
        multiline ? 'min-h-14' : 'h-14',
        { 'opacity-38': disabled },
      ]"
    >
      <textarea
        v-if="multiline"
        :id="inputId"
        v-model="model"
        rows="3"
        :required="required"
        :disabled="disabled"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="help ? helpId : undefined"
        class="field-sizing-content min-h-20 min-w-0 flex-1 resize-none bg-transparent py-3 text-body-large text-on-surface outline-none placeholder:text-on-surface-variant"
      />
      <input
        v-else
        :id="inputId"
        :value="model"
        :type="type"
        :required="required"
        :disabled="disabled"
        :autocomplete="autocomplete"
        :min="min"
        :max="max"
        :step="step"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="help ? helpId : undefined"
        class="h-full min-w-0 flex-1 bg-transparent text-body-large text-on-surface outline-none placeholder:text-on-surface-variant"
        @input="model = ($event.target as HTMLInputElement).value"
      />
      <AreaIcon v-if="error" name="error" class="text-error" />
    </div>
    <p
      v-if="help"
      :id="helpId"
      class="px-4 text-body-small"
      :class="error ? 'text-error' : 'text-on-surface-variant'"
    >
      {{ help }}
    </p>
  </div>
</template>
