<script setup lang="ts">
import type { ParamDescriptor } from '@area/contracts';
import { AreaButton, AreaCheckbox, AreaSelect, AreaSwitch, AreaTextField } from '@area/ui';
import { computed, ref, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useConnections } from '../api/connections';
import { useLocale } from '../i18n';
import { localize } from '../i18n/translated';
import type { Params } from './graph';
import MappedTextField from './MappedTextField.vue';
import { useParamOptions } from './options';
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
  node,
  error = undefined,
  disabled = false,
} = defineProps<{
  param: ParamDescriptor;
  value: Params[string] | undefined;
  /** The node the param belongs to: a dynamic select asks its choices with the others' values. */
  node: {
    id: string;
    ref: string;
    service: string;
    params: Params;
    labelOf: (key: string) => string;
  };
  error?: string;
  disabled?: boolean;
}>();
const emit = defineEmits<{ update: [value: Params[string] | undefined] }>();

const { t } = useI18n();
const uid = useId();
const lang = useLocale();
const text = (value: Parameters<typeof localize>[0]) => localize(value, lang()).text;

const label = computed(() => text(param.label));
const required = computed(() => param.required !== false);

/** Values of `{{ ... }}` come from earlier nodes (mapping, #249): shown as text whatever the type. */
const isReference = computed(
  () => typeof value === 'string' && /^\{\{[^{}]*\}\}$/.test(value.trim()),
);
const { state: list, retry } = useParamOptions(
  () => node.ref,
  () => param,
  () => node.params,
);
const connections = useConnections();
/** Where the user lets AREA reach more of their account, when what they want is not in the list. */
const installUrl = computed(() =>
  list.value.status === 'ready'
    ? connections.data.value?.connections.find((c) => c.service === node.ref.split('.')[0])
        ?.installUrl
    : undefined,
);
/** A dynamic list that cannot be shown yet: the select stays, disabled, until it can. */
const listPending = computed(() => ['waiting', 'loading'].includes(list.value.status));
const widget = computed(() => {
  if (isReference.value) return 'text';
  if (param.type === 'select') {
    const status = list.value.status;
    // Without its list (not connected, connector down), the value can still be typed.
    if (status !== 'static' && status !== 'ready' && !listPending.value) return 'dynamic';
    return param.multiple && !listPending.value ? 'checkboxes' : 'select';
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
  const state = list.value;
  if (state.status === 'waiting')
    parts.push(t('builder.panel.fillFirst', { names: state.missing.map(node.labelOf).join(', ') }));
  else if (state.status === 'loading') parts.push(t('builder.panel.loadingChoices'));
  else if (state.status === 'ready' && !state.options.length)
    parts.push(t('builder.panel.noChoices', { name: node.service }));
  else if (state.status === 'not_connected' || state.status === 'connection_revoked')
    parts.push(t(`builder.panel.${state.status}`, { name: node.service }));
  else if (state.status === 'failed') parts.push(t('builder.panel.choicesFailed'));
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

const chosen = computed(() =>
  Array.isArray(value) ? (value as string[]) : typeof value === 'string' ? [value] : [],
);
const options = computed(() => {
  if ('options' in param)
    return param.options.map((option) => ({ value: option.value, label: text(option.label) }));
  if (list.value.status !== 'ready') return [];
  // A saved value missing from the account's list (deleted channel, other account) stays visible.
  const fetched = list.value.options;
  const gone = chosen.value
    .filter((v) => !fetched.some((option) => option.value === v))
    .map((v) => ({ value: v, label: t('builder.panel.notInList', { value: v }) }));
  return [...fetched, ...gone];
});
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
  <MappedTextField
    v-if="widget === 'string' || widget === 'text' || widget === 'dynamic'"
    :node-id="node.id"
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
      :disabled="disabled || listPending"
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
  <div v-if="list.status === 'not_connected' || list.status === 'connection_revoked'" class="-mt-2">
    <RouterLink :to="{ name: 'services' }" class="text-label-large text-primary underline">
      {{
        t(list.status === 'not_connected' ? 'builder.panel.connect' : 'builder.panel.reconnect', {
          name: node.service,
        })
      }}
    </RouterLink>
  </div>
  <div v-else-if="installUrl && !disabled" class="-mt-2 flex flex-wrap items-center gap-x-2">
    <!-- A new tab: the workflow being edited stays open. -->
    <a
      :href="installUrl"
      target="_blank"
      rel="noopener"
      class="text-label-large text-primary underline"
    >
      {{ t('builder.panel.chooseAccess', { name: node.service }) }}
    </a>
    <AreaButton variant="text" @click="retry">{{ t('builder.panel.retryChoices') }}</AreaButton>
  </div>
  <div v-else-if="list.status === 'failed'" class="-mt-2">
    <AreaButton variant="text" @click="retry">{{ t('builder.panel.retryChoices') }}</AreaButton>
  </div>
</template>
