<script setup lang="ts">
import { validateReferences, type Rule } from '@area/contracts';
import { AreaButton, AreaIcon, AreaSelect, AreaTextField } from '@area/ui';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useBuilderStore } from '../stores/builder';
import { useCatalogue } from './catalogue';
import {
  fit,
  isUnary,
  OPERATORS,
  setCondition,
  valueProblem,
  valueType,
  type ConditionParams,
  type KeyType,
} from './condition';
import { useDataKeys } from './data';
import PanelShell from './PanelShell.vue';
import { toNumber } from './params';

/**
 * The rules of the condition (#250, ADR-0022): data from an earlier step, a test
 * in words filtered by the data's type, and a value; joined by "all" or "any".
 * The then branch runs when it matches, the else branch otherwise.
 */
const { nodeId } = defineProps<{ nodeId: string }>();
const emit = defineEmits<{ close: []; remove: [] }>();

const { t } = useI18n();
const store = useBuilderStore();
const { forReferences } = useCatalogue();
const { describe, before } = useDataKeys();

const params = computed<ConditionParams | undefined>(() => {
  const node = store.graph.nodes[nodeId];
  return node?.kind === 'condition' ? node.params : undefined;
});
const keys = computed(() => before(nodeId).flatMap((group) => group.keys));
const broken = computed(
  () =>
    new Set(
      validateReferences(store.graph, forReferences.value)
        .filter((e) => e.nodeId === nodeId)
        .map((e) => e.reference),
    ),
);

const typeOf = (rule: Rule): KeyType | undefined => describe(rule.key)?.type;

function save(next: ConditionParams) {
  store.edit({ graph: setCondition(store.graph, nodeId, next) }, `${nodeId}:condition`);
}
/** `refit` after the data or the test changed: the operator and value must still fit its type. */
function change(index: number, rule: Rule, refit = false) {
  const rules = [...params.value!.rules];
  const type = typeOf(rule);
  rules[index] = refit && type ? fit(rule, type) : rule;
  save({ ...params.value!, rules });
}
function addRule() {
  const first = keys.value[0];
  if (!first) return;
  save({
    ...params.value!,
    rules: [...params.value!.rules, fit({ key: first.path, operator: 'eq' }, first.type)],
  });
}
function removeRule(index: number) {
  save({ ...params.value!, rules: params.value!.rules.filter((_, i) => i !== index) });
}

function keyOptions(rule: Rule) {
  const options = keys.value.map((key) => ({ value: key.path, label: key.label }));
  if (!options.some((o) => o.value === rule.key))
    options.push({ value: rule.key, label: t('builder.mapping.broken', { reference: rule.key }) });
  return options;
}
const operatorOptions = (rule: Rule) =>
  OPERATORS[typeOf(rule) ?? 'string'].map((op) => ({
    value: op,
    label: t(`builder.condition.op.${op}`),
  }));
const keyError = (rule: Rule) =>
  broken.value.has(rule.key) || !describe(rule.key) ? t('builder.condition.brokenKey') : undefined;
const valueError = (rule: Rule) => {
  const expected = valueProblem(rule, typeOf(rule));
  return expected && t(`builder.condition.expects.${expected}`);
};
const joins = computed(() => [
  { value: 'AND', label: t('builder.condition.all') },
  { value: 'OR', label: t('builder.condition.any') },
]);
const booleans = computed(() => [
  { value: 'true', label: t('builder.condition.true') },
  { value: 'false', label: t('builder.condition.false') },
]);
</script>

<template>
  <PanelShell
    v-if="params"
    :title="t('builder.conditionTitle')"
    :subtitle="t('builder.condition.subtitle')"
    :focus-key="nodeId"
    @close="emit('close')"
  >
    <template #tile>
      <span
        aria-hidden="true"
        class="grid size-10 shrink-0 place-items-center rounded-medium border-l-4 border-tertiary bg-surface-container-highest"
      >
        <AreaIcon name="callSplit" :size="20" />
      </span>
    </template>

    <p class="text-body-medium text-on-surface-variant">{{ t('builder.condition.explain') }}</p>
    <AreaSelect
      :label="t('builder.condition.join')"
      :options="joins"
      :model-value="params.join"
      :disabled="!store.editable || params.rules.length < 2"
      @update:model-value="
        (join?: string) => join && save({ ...params!, join: join as ConditionParams['join'] })
      "
    />

    <fieldset
      v-for="(rule, index) in params.rules"
      :key="index"
      class="flex flex-col gap-3 rounded-large border border-outline-variant p-3"
    >
      <legend class="px-1 text-label-large text-on-surface">
        {{ t('builder.condition.rule', { n: index + 1 }) }}
      </legend>
      <div class="flex flex-col gap-1">
        <AreaSelect
          :label="t('builder.condition.key')"
          :options="keyOptions(rule)"
          :model-value="rule.key"
          :disabled="!store.editable"
          @update:model-value="(key?: string) => key && change(index, { ...rule, key }, true)"
        />
        <p v-if="keyError(rule)" class="text-body-small text-error">{{ keyError(rule) }}</p>
      </div>
      <AreaSelect
        :label="t('builder.condition.operator')"
        :options="operatorOptions(rule)"
        :model-value="rule.operator"
        :disabled="!store.editable"
        @update:model-value="
          (operator?: string) =>
            operator && change(index, { ...rule, operator: operator as Rule['operator'] }, true)
        "
      />
      <template v-if="valueType(rule.operator, typeOf(rule) ?? 'string') === 'boolean'">
        <div class="flex flex-col gap-1">
          <AreaSelect
            :label="t('builder.condition.value')"
            :options="booleans"
            :model-value="typeof rule.value === 'boolean' ? String(rule.value) : undefined"
            :disabled="!store.editable"
            @update:model-value="
              (value?: string) => value && change(index, { ...rule, value: value === 'true' })
            "
          />
          <p v-if="valueError(rule)" class="text-body-small text-error">{{ valueError(rule) }}</p>
        </div>
      </template>
      <AreaTextField
        v-else-if="!isUnary(rule.operator)"
        :label="t('builder.condition.value')"
        :type="valueType(rule.operator, typeOf(rule) ?? 'string') === 'number' ? 'number' : 'text'"
        :model-value="rule.value === undefined ? '' : String(rule.value)"
        :error="valueError(rule)"
        :disabled="!store.editable"
        @update:model-value="
          (text: string) =>
            change(index, {
              ...rule,
              value:
                valueType(rule.operator, typeOf(rule) ?? 'string') === 'number'
                  ? (toNumber(text) ?? text)
                  : text,
            })
        "
      />
      <div class="flex justify-end">
        <AreaButton
          variant="text"
          :disabled="!store.editable"
          :aria-label="t('builder.condition.removeRule', { n: index + 1 })"
          @click="removeRule(index)"
        >
          <AreaIcon name="delete" :size="18" />{{ t('builder.condition.removeRuleShort') }}
        </AreaButton>
      </div>
    </fieldset>

    <p v-if="!params.rules.length" class="text-body-medium text-on-surface-variant">
      {{ t('builder.condition.empty') }}
    </p>
    <div>
      <AreaButton variant="tonal" :disabled="!store.editable || !keys.length" @click="addRule">
        <AreaIcon name="add" :size="18" />{{ t('builder.condition.addRule') }}
      </AreaButton>
      <p v-if="!keys.length" class="mt-2 text-body-small text-on-surface-variant">
        {{ t('builder.condition.noData') }}
      </p>
    </div>

    <template #footer>
      <span />
      <AreaButton
        variant="text"
        class="text-error!"
        :disabled="!store.editable"
        @click="emit('remove')"
      >
        {{ t('builder.condition.remove') }}
      </AreaButton>
    </template>
  </PanelShell>
</template>
