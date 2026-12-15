<script setup lang="ts">
import { validateCatalogue, type ParamDescriptor } from '@area/contracts';
import { AreaButton } from '@area/ui';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useLocale } from '../i18n';
import { localize } from '../i18n/translated';
import { useBuilderStore } from '../stores/builder';
import { useCatalogue } from './catalogue';
import { setParam, type Params } from './graph';
import PanelShell from './PanelShell.vue';
import ParamField from './ParamField.vue';

/**
 * The parameters of the selected node (#248, mock in mocks/builder-panel): a side
 * panel on wide windows, a bottom sheet on narrow ones. Each change is a graph
 * edit, saved with the rest.
 */
const { nodeId } = defineProps<{ nodeId: string }>();
const emit = defineEmits<{ close: []; change: []; remove: [] }>();

const { t } = useI18n();
const lang = useLocale();
const store = useBuilderStore();
const { nodes, forValidation, about } = useCatalogue();

const node = computed(() => {
  const found = store.graph.nodes[nodeId];
  return found && found.kind !== 'condition' ? found : undefined;
});
const entry = computed(() => (node.value ? nodes.value.get(node.value.ref) : undefined));
const kindName = computed(() =>
  t(node.value?.kind === 'trigger' ? 'builder.kind.action' : 'builder.kind.reactionName'),
);

/** Errors of this node: checked while typing, once the catalogue is there; else the server's. */
const live = computed(() =>
  about.data.value
    ? validateCatalogue(store.graph, forValidation.value).filter((e) => e.nodeId === nodeId)
    : store.errors.filter((e) => e.nodeId === nodeId),
);

// An empty required field is only an error once the user left it empty, or after a save said so.
const touched = ref(new Set<string>());
watch(
  () => nodeId,
  () => (touched.value = new Set()),
);

function fieldError(param: ParamDescriptor): string | undefined {
  const error = live.value.find((e) => e.param === param.key);
  if (!error) return undefined;
  if (error.code === 'missing_param') {
    const reported = store.errors.some((e) => e.nodeId === nodeId && e.param === param.key);
    return touched.value.has(param.key) || reported ? t('builder.panel.required') : undefined;
  }
  return t('builder.panel.invalid');
}

/** Problems of the node itself, not of one field. */
const alerts = computed(() => {
  const list: string[] = [];
  const service = entry.value?.service.label ?? '';
  if (!entry.value && about.data.value) list.push(t('builder.panel.unknown'));
  if (live.value.some((e) => e.code === 'wrong_kind')) list.push(t('builder.panel.wrongKind'));
  if (
    entry.value &&
    (!entry.value.service.available ||
      store.errors.some((e) => e.nodeId === nodeId && e.code === 'service_unavailable'))
  )
    list.push(t('builder.panel.unavailable', { name: service }));
  if (entry.value?.descriptor.deprecated) list.push(t('builder.panel.deprecated'));
  const unused = live.value.filter((e) => e.code === 'unknown_param').map((e) => e.param);
  if (unused.length) list.push(t('builder.panel.unused', { keys: unused.join(', ') }));
  return list;
});

/** What a dynamic select needs to ask for its choices. */
const context = computed(() => ({
  id: nodeId,
  ref: node.value?.ref ?? '',
  service: entry.value?.service.label ?? '',
  params: node.value?.params ?? {},
  labelOf: (key: string) => {
    const param = entry.value?.descriptor.params.find((p) => p.key === key);
    return param ? localize(param.label, lang()).text : key;
  },
}));

function update(key: string, value: Params[string] | undefined) {
  touched.value.add(key);
  store.edit({ graph: setParam(store.graph, nodeId, key, value) }, `${nodeId}:${key}`);
}
</script>

<template>
  <PanelShell
    v-if="node"
    :title="entry?.label ?? node.ref"
    :subtitle="entry ? `${entry.service.label} · ${kindName}` : kindName"
    :focus-key="nodeId"
    @close="emit('close')"
  >
    <template #tile>
      <span
        aria-hidden="true"
        class="grid size-10 shrink-0 place-items-center rounded-medium border-l-4 bg-surface-container-highest text-title-medium"
        :style="entry ? { borderLeftColor: entry.service.color } : undefined"
      >
        {{ (entry?.service.label ?? '?').charAt(0) }}
      </span>
    </template>

    <p
      v-for="alert in alerts"
      :key="alert"
      class="rounded-medium bg-error-container px-3.5 py-2.5 text-body-medium text-on-error-container"
    >
      {{ alert }}
    </p>
    <p v-if="entry" class="text-body-medium text-on-surface-variant">
      {{ entry.description }}
    </p>
    <ParamField
      v-for="param in entry?.descriptor.params ?? []"
      :key="`${node.ref}:${param.key}`"
      :param="param"
      :value="node.params[param.key]"
      :node="context"
      :error="fieldError(param)"
      :disabled="!store.editable"
      @update="(value) => update(param.key, value)"
    />
    <p
      v-if="entry && !entry.descriptor.params.length"
      class="text-body-medium text-on-surface-variant"
    >
      {{ t('builder.panel.noParams') }}
    </p>

    <template #footer>
      <AreaButton variant="text" :disabled="!store.editable" @click="emit('change')">
        {{
          t(node.kind === 'trigger' ? 'builder.panel.changeAction' : 'builder.panel.changeReaction')
        }}
      </AreaButton>
      <AreaButton
        v-if="node.kind !== 'trigger'"
        variant="text"
        class="text-error!"
        :disabled="!store.editable"
        @click="emit('remove')"
      >
        {{ t('builder.panel.remove') }}
      </AreaButton>
    </template>
  </PanelShell>
</template>
