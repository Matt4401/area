<script setup lang="ts">
import { AreaButton, AreaCombobox, AreaDialog } from '@area/ui';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useCatalogue } from './catalogue';
import type { NewStep } from './graph';

/**
 * Chooses the trigger, or the step to insert (#247). A plain searchable list
 * for now; #248 replaces it with the full picker and the parameter panel.
 */
const { forTrigger, allowCondition } = defineProps<{
  forTrigger: boolean;
  allowCondition: boolean;
}>();
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{ trigger: [ref: string]; step: [step: NewStep] }>();

const { t } = useI18n();
const { offered } = useCatalogue();
const choice = ref<string>();
watch(open, () => (choice.value = undefined));

const options = computed(() =>
  offered(forTrigger ? 'action' : 'reaction').map((node) => ({
    value: node.id,
    label: `${node.service.label} › ${node.label}`,
  })),
);

function add() {
  if (!choice.value) return;
  if (forTrigger) emit('trigger', choice.value);
  else emit('step', { kind: 'reaction', ref: choice.value });
  open.value = false;
}
</script>

<template>
  <AreaDialog
    v-model:open="open"
    :title="t(forTrigger ? 'builder.insert.triggerTitle' : 'builder.insert.title')"
    :close-label="t('builder.insert.cancel')"
  >
    <form class="flex flex-col gap-3" @submit.prevent="add">
      <AreaCombobox
        v-model="choice"
        :label="t(forTrigger ? 'builder.insert.action' : 'builder.insert.reaction')"
        :options="options"
        :empty-text="t('builder.insert.none')"
        :toggle-label="t('builder.insert.toggle')"
      />
      <AreaButton type="submit" :disabled="!choice">{{ t('builder.insert.add') }}</AreaButton>
    </form>
    <template v-if="!forTrigger && allowCondition">
      <p class="text-body-medium text-on-surface-variant">{{ t('builder.insert.or') }}</p>
      <AreaButton variant="tonal" @click="(emit('step', { kind: 'condition' }), (open = false))">
        {{ t('builder.insert.condition') }}
      </AreaButton>
    </template>
  </AreaDialog>
</template>
