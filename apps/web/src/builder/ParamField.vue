<script setup lang="ts">
import type { ParamDescriptor } from '@area/contracts';
import { AreaCheckbox, AreaSelect, AreaSwitch, AreaTextField } from '@area/ui';
import { computed, ref, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { DEFAULT_LOCALE, isLocale } from '../i18n';
import { localize } from '../i18n/translated';
import type { Params } from './graph';
import {
  DURATION_UNITS,
  fromLocalInput,
  secondsIn,
  splitDuration,
  toLocalInput,
  toNumber,
  type DurationUnit,
} from './params';

/**
 * One parameter of a node, with the widget its type asks for (#248). Emits the
 * value to store, `undefined` when the field is emptied.
 */
const {
  param,
  value,
  error = undefined,
  disabled = false,
} = defineProps<{
  param: ParamDescriptor;
  value: Params[string] | undefined;
  error?: string;
  disabled?: boolean;
}>();
const emit = defineEmits<{ update: [value: Params[string] | undefined] }>();

const { t, locale } = useI18n();
const uid = useId();
const text = (value: Parameters<typeof localize>[0]) =>
  localize(value, isLocale(locale.value) ? locale.value : DEFAULT_LOCALE).text;

const label = computed(() => text(param.label));
const required = computed(() => param.required !== false);

/** Values of `{{ ... }}` come from earlier nodes (mapping, #249): shown as text whatever the type. */
const isReference = computed(
  () => typeof value === 'string' && /^\{\{[^{}]*\}\}$/.test(value.trim()),
);
const widget = computed(() => {
  if (isReference.value) return 'text';
  if (param.type === 'select') {
    if (!('options' in param)) return 'dynamic';
    return param.multiple ? 'checkboxes' : 'select';
  }
  return param.type;
});

const span = (seconds: number) => {
  const { amount, unit } = splitDuration(seconds);
  return t(`builder.panel.unit.${unit}`, { n: amount }, amount);
};
/** The limits of the value, in words: shown under the field and with its error. */
const limits = computed(() => {
  if (param.type === 'number' || param.type === 'duration') {
    const show = (n: number) => (param.type === 'duration' ? span(n) : String(n));
    const { min, max } = param;
    if (min !== undefined && max !== undefined)
      return t('builder.panel.between', { min: show(min), max: show(max) });
    if (min !== undefined) return t('builder.panel.atLeast', { min: show(min) });
    if (max !== undefined) return t('builder.panel.atMost', { max: show(max) });
    if (param.type === 'number' && param.integer) return t('builder.panel.integer');
  }
  if ((param.type === 'string' || param.type === 'text') && param.maxLength !== undefined)
    return t('builder.panel.maxLength', { n: param.maxLength });
  return undefined;
});
const help = computed(() => {
  const parts = [param.description && text(param.description), limits.value];
  if (widget.value === 'dynamic') parts.push(t('builder.panel.dynamic'));
  return parts.filter(Boolean).join(' ') || undefined;
});
const shownError = computed(() =>
  error && limits.value && error === t('builder.panel.invalid')
    ? `${error} ${limits.value}`
    : error,
);

const asText = computed(() => {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
});
function setText(next: string) {
  if (param.type === 'select' && param.multiple && !isReference.value) {
    const items = next
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    emit('update', items.length ? items : undefined);
  } else emit('update', next === '' ? undefined : next);
}

const options = computed(() =>
  'options' in param
    ? param.options.map((option) => ({ value: option.value, label: text(option.label) }))
    : [],
);
const chosen = computed(() => (Array.isArray(value) ? (value as string[]) : []));
function toggle(option: string, on: boolean | 'indeterminate') {
  const next = on === true ? [...chosen.value, option] : chosen.value.filter((v) => v !== option);
  emit('update', next.length ? next : undefined);
}

// A duration is stored in seconds; the unit is only how it is typed.
const unit = ref<DurationUnit>('minutes');
// Keep the unit the user picked while it shows the value whole: 90 minutes stays in minutes.
watch(
  () => value,
  (seconds, before) => {
    if (typeof seconds !== 'number') return;
    if (before === undefined || seconds % secondsIn(unit.value) !== 0)
      unit.value = splitDuration(seconds).unit;
  },
  { immediate: true },
);
const amount = computed(() =>
  typeof value === 'number' ? String(value / secondsIn(unit.value)) : '',
);
function setAmount(next: string) {
  const n = toNumber(next);
  emit('update', n === undefined ? undefined : Math.round(n * secondsIn(unit.value)));
}
function setUnit(next: DurationUnit) {
  const n = toNumber(amount.value);
  unit.value = next;
  if (n !== undefined) emit('update', n * secondsIn(next));
}
const units = computed(() =>
  DURATION_UNITS.map(([name]) => ({ value: name, label: t(`builder.panel.units.${name}`) })),
);
</script>

<template>
  <AreaTextField
    v-if="widget === 'string' || widget === 'text' || widget === 'dynamic'"
    :label="label"
    :model-value="asText"
    :multiline="widget === 'text'"
    :required="required"
    :disabled="disabled"
    :supporting-text="help"
    :error="shownError"
    @update:model-value="setText"
  />
  <AreaTextField
    v-else-if="widget === 'number'"
    type="number"
    :label="label"
    :model-value="asText"
    :min="param.type === 'number' ? param.min : undefined"
    :max="param.type === 'number' ? param.max : undefined"
    :step="param.type === 'number' && param.integer ? 1 : 'any'"
    :required="required"
    :disabled="disabled"
    :supporting-text="help"
    :error="shownError"
    @update:model-value="(next: string) => emit('update', toNumber(next))"
  />
  <AreaTextField
    v-else-if="widget === 'datetime'"
    type="datetime-local"
    :label="label"
    :model-value="typeof value === 'string' ? toLocalInput(value) : ''"
    :required="required"
    :disabled="disabled"
    :supporting-text="help"
    :error="shownError"
    @update:model-value="(next: string) => emit('update', fromLocalInput(next))"
  />
  <div v-else class="flex flex-col gap-1">
    <AreaSwitch
      v-if="widget === 'boolean'"
      :label="label"
      :model-value="value === true"
      :disabled="disabled"
      @update:model-value="(on: boolean) => emit('update', on)"
    />
    <AreaSelect
      v-else-if="widget === 'select'"
      :label="required ? `${label} *` : label"
      :options="options"
      :model-value="typeof value === 'string' ? value : undefined"
      :placeholder="t('builder.panel.choose')"
      :disabled="disabled"
      @update:model-value="(next?: string) => emit('update', next)"
    />
    <fieldset v-else-if="widget === 'checkboxes'" class="flex flex-col gap-1">
      <legend class="mb-1 text-body-small text-on-surface-variant">
        {{ label }}<span v-if="required" aria-hidden="true"> *</span>
      </legend>
      <AreaCheckbox
        v-for="option in options"
        :key="option.value"
        :label="option.label"
        :model-value="chosen.includes(option.value)"
        :disabled="disabled"
        @update:model-value="(on: boolean | 'indeterminate') => toggle(option.value, on)"
      />
    </fieldset>
    <fieldset v-else-if="widget === 'duration'" class="flex flex-col gap-1">
      <legend class="mb-1 text-body-small text-on-surface-variant">
        {{ label }}<span v-if="required" aria-hidden="true"> *</span>
      </legend>
      <div class="grid grid-cols-2 gap-2">
        <AreaTextField
          :id="`${uid}-amount`"
          type="number"
          :label="t('builder.panel.amount')"
          :model-value="amount"
          :min="0"
          step="any"
          :disabled="disabled"
          @update:model-value="setAmount"
        />
        <AreaSelect
          :label="t('builder.panel.unitLabel')"
          :options="units"
          :model-value="unit"
          :disabled="disabled"
          @update:model-value="(next?: string) => next && setUnit(next as DurationUnit)"
        />
      </div>
    </fieldset>
    <p
      v-if="shownError || help"
      class="text-body-small"
      :class="shownError ? 'text-error' : 'text-on-surface-variant'"
    >
      {{ shownError ?? help }}
    </p>
  </div>
</template>
