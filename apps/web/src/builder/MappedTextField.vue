<script setup lang="ts">
import { validateReferences } from '@area/contracts';
import { AreaButton, AreaDialog, AreaIcon, AreaTextField } from '@area/ui';
import { computed, nextTick, ref, useId } from 'vue';
import { useI18n } from 'vue-i18n';
import { useBuilderStore } from '../stores/builder';
import { useCatalogue } from './catalogue';
import { useDataKeys } from './data';
import { insertAt, referenceTo, removeAt, segments } from './mapping';

/**
 * A text parameter that can use data from earlier nodes (#249). The value stays
 * plain text with `{{ node.key }}` in it; each reference shows as a chip under
 * the field, named in words and marked when it no longer points anywhere.
 * "Insert data", or typing `{{`, opens the keys of the earlier nodes.
 */
const {
  nodeId,
  label,
  multiline = false,
  required = false,
  disabled = false,
  supportingText = undefined,
  error = undefined,
} = defineProps<{
  nodeId: string;
  label: string;
  multiline?: boolean;
  required?: boolean;
  disabled?: boolean;
  supportingText?: string;
  error?: string;
}>();
const model = defineModel<string>({ required: true });

const { t } = useI18n();
const store = useBuilderStore();
const { forReferences } = useCatalogue();
const { describe, before } = useDataKeys();
const uid = useId();

const broken = computed(
  () =>
    new Set(
      validateReferences(store.graph, forReferences.value)
        .filter((e) => e.nodeId === nodeId)
        .map((e) => e.reference),
    ),
);
const chips = computed(() =>
  segments(model.value).flatMap((part) => {
    if (part.kind !== 'reference') return [];
    const data = broken.value.has(part.reference) ? undefined : describe(part.reference);
    return [
      {
        start: part.start,
        valid: !!data,
        text: data?.label ?? t('builder.mapping.broken', { reference: part.reference }),
      },
    ];
  }),
);

/** The keys the node may use, by earlier node. */
const sources = computed(() => before(nodeId));

const picking = ref(false);
let caret = 0;
const input = () => document.getElementById(uid) as HTMLInputElement | HTMLTextAreaElement | null;

function openPicker() {
  caret = input()?.selectionStart ?? model.value.length;
  picking.value = true;
}
/** Typing `{{` opens the list, as if "Insert data" was pressed. */
function onType(next: string) {
  const grew = next.length > model.value.length;
  model.value = next;
  const at = input()?.selectionStart ?? next.length;
  if (grew && next.slice(at - 2, at) === '{{' && next[at - 3] !== '\\' && sources.value.length) {
    caret = at;
    picking.value = true;
  }
}
async function insert(path: string) {
  const result = insertAt(model.value, caret, referenceTo(path));
  model.value = result.text;
  picking.value = false;
  await nextTick();
  const field = input();
  field?.focus();
  field?.setSelectionRange(result.caret, result.caret);
}
function remove(start: number) {
  model.value = removeAt(model.value, start);
  input()?.focus();
}
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <AreaTextField
      :id="uid"
      :label="label"
      :model-value="model"
      :multiline="multiline"
      :required="required"
      :disabled="disabled"
      :supporting-text="supportingText"
      :error="error"
      @update:model-value="onType"
    />
    <div class="flex flex-wrap items-center gap-1.5">
      <ul
        v-if="chips.length"
        class="contents"
        :aria-label="t('builder.mapping.used', { name: label })"
      >
        <li
          v-for="chip in chips"
          :key="chip.start"
          class="flex h-8 items-center gap-1 rounded-small border pr-1 pl-2.5 text-label-large"
          :class="
            chip.valid
              ? 'border-transparent bg-secondary-container text-on-secondary-container'
              : 'border-error text-error'
          "
        >
          <AreaIcon v-if="!chip.valid" name="error" :size="16" />
          <span>{{ chip.text }}</span>
          <button
            type="button"
            class="state-layer grid size-6 place-items-center rounded-full"
            :aria-label="t('builder.mapping.remove', { chip: chip.text })"
            :disabled="disabled"
            @click="remove(chip.start)"
          >
            <AreaIcon name="close" :size="16" />
          </button>
        </li>
      </ul>
      <AreaButton
        v-if="sources.length"
        variant="text"
        :disabled="disabled"
        :aria-label="t('builder.mapping.insertIn', { name: label })"
        @click="openPicker"
      >
        <AreaIcon name="add" :size="18" />{{ t('builder.mapping.insert') }}
      </AreaButton>
    </div>

    <AreaDialog
      v-model:open="picking"
      :title="t('builder.mapping.title')"
      :description="t('builder.mapping.hint', { name: label })"
      :close-label="t('builder.mapping.cancel')"
    >
      <section
        v-for="source in sources"
        :key="source.id"
        :aria-labelledby="`${uid}-${source.id}`"
        class="flex flex-col"
      >
        <h3 :id="`${uid}-${source.id}`" class="px-1 py-1 text-label-large">
          {{ source.name }}
        </h3>
        <ul>
          <li v-for="item in source.keys" :key="item.path">
            <button
              type="button"
              class="state-layer w-full rounded-medium px-3 py-2.5 text-left text-body-large text-on-surface"
              :aria-describedby="`${uid}-${source.id}`"
              @click="insert(item.path)"
            >
              {{ item.keyLabel }}
            </button>
          </li>
        </ul>
      </section>
    </AreaDialog>
  </div>
</template>
