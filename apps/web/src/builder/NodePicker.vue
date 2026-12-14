<script setup lang="ts">
import { AreaDialog, AreaIcon } from '@area/ui';
import { useQuery } from '@tanstack/vue-query';
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api, unwrap } from '../api/client';
import { useCatalogue, type CatalogueNode } from './catalogue';

/**
 * Chooses an Action (the trigger) or a REAction (#248, mock in mocks/builder-panel):
 * a search field over the offered nodes, grouped by service. Arrow keys move
 * through the results; Enter in the search field takes the first one.
 */
const { kind, title, allowCondition } = defineProps<{
  kind: 'action' | 'reaction';
  title: string;
  allowCondition: boolean;
}>();
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{ pick: [node: CatalogueNode]; condition: [] }>();

const { t } = useI18n();
const { offered } = useCatalogue();
const connections = useQuery({
  queryKey: ['connections'],
  queryFn: () => unwrap(api.GET('/api/connections')),
});
const uid = useId();

const search = ref('');
watch(open, () => (search.value = ''));

// Case and accents do not matter: "reaction" finds "Réaction".
const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
const matches = (...texts: string[]) => {
  const query = fold(search.value.trim());
  return !query || texts.some((text) => fold(text).includes(query));
};

/** A service the user must connect (or reconnect) before its nodes can run. */
function connectionNote(service: CatalogueNode['service']): string | undefined {
  if (!service.oauth) return undefined;
  const status = connections.data.value?.connections.find((c) => c.service === service.name);
  if (!status || status.status === 'connected') return undefined;
  return t(`builder.picker.${status.status === 'revoked' ? 'revoked' : 'notConnected'}`);
}

const groups = computed(() => {
  const byService = new Map<
    string,
    { service: CatalogueNode['service']; nodes: CatalogueNode[] }
  >();
  for (const node of offered(kind)) {
    if (!matches(node.label, node.description, node.service.label)) continue;
    const group = byService.get(node.service.name) ?? { service: node.service, nodes: [] };
    group.nodes.push(node);
    byService.set(node.service.name, group);
  }
  return [...byService.values()]
    .sort((a, b) => a.service.label.localeCompare(b.service.label))
    .map((group) => ({ ...group, note: connectionNote(group.service) }));
});
const showCondition = computed(
  () =>
    allowCondition &&
    matches(
      t('builder.picker.condition'),
      t('builder.picker.conditionHint'),
      t('builder.picker.logic'),
    ),
);

const list = useTemplateRef<HTMLElement>('list');
const choices = () => [...(list.value?.querySelectorAll<HTMLElement>('[data-choice]') ?? [])];

/** Up and down arrows move between the results, from the search field too. */
function move(event: KeyboardEvent) {
  const all = choices();
  if (!all.length) return;
  const at = all.indexOf(document.activeElement as HTMLElement);
  const step = event.key === 'ArrowDown' ? 1 : -1;
  event.preventDefault();
  const next = at === -1 ? (step === 1 ? 0 : all.length - 1) : at + step;
  if (next < 0) return void document.getElementById(`${uid}-search`)?.focus();
  all[Math.min(next, all.length - 1)]?.focus();
}

/** The dialog opens on the search field, not on its close button. */
function focusSearch(event: Event) {
  event.preventDefault();
  document.getElementById(`${uid}-search`)?.focus();
}

function pick(node: CatalogueNode) {
  emit('pick', node);
  open.value = false;
}
function condition() {
  emit('condition');
  open.value = false;
}
async function first() {
  await nextTick();
  choices()[0]?.click();
}
</script>

<template>
  <AreaDialog
    v-model:open="open"
    :title="title"
    :close-label="t('builder.picker.cancel')"
    @open-auto-focus="focusSearch"
  >
    <div
      class="flex h-12 items-center gap-2 rounded-full border border-outline px-4 focus-within:border-2 focus-within:border-primary focus-within:px-[15px]"
    >
      <AreaIcon name="search" :size="20" />
      <input
        :id="`${uid}-search`"
        v-model="search"
        type="search"
        :aria-label="t('builder.picker.search')"
        :aria-controls="`${uid}-results`"
        :placeholder="t('builder.picker.search')"
        class="h-full min-w-0 flex-1 bg-transparent text-body-large text-on-surface outline-none placeholder:text-on-surface-variant"
        @keydown.down="move"
        @keydown.up="move"
        @keydown.enter.prevent="first"
      />
    </div>

    <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -- arrow keys move between the buttons inside -->
    <div
      :id="`${uid}-results`"
      ref="list"
      class="-mx-2 flex flex-col gap-2"
      @keydown.down="move"
      @keydown.up="move"
    >
      <section
        v-for="group in groups"
        :key="group.service.name"
        :aria-labelledby="`${uid}-${group.service.name}`"
      >
        <h3
          class="flex flex-wrap items-center gap-2 px-2 py-1 text-label-large text-on-surface-variant"
        >
          <span
            aria-hidden="true"
            class="grid size-6 place-items-center rounded-small border-l-4 bg-surface-container-highest text-label-small"
            :style="{ borderLeftColor: group.service.color }"
          >
            {{ group.service.label.charAt(0) }}
          </span>
          <span :id="`${uid}-${group.service.name}`">{{ group.service.label }}</span>
          <template v-if="group.note">
            <span class="text-error">· {{ group.note }}</span>
            <RouterLink :to="{ name: 'services' }" class="text-primary underline">
              {{ t('builder.picker.connect', { name: group.service.label }) }}
            </RouterLink>
          </template>
        </h3>
        <ul>
          <li v-for="node in group.nodes" :key="node.id">
            <button
              type="button"
              data-choice
              class="state-layer flex w-full flex-col items-start rounded-medium px-3 py-2.5 text-left focus-visible:bg-secondary-container"
              :aria-labelledby="`${uid}-${node.id}`"
              :aria-describedby="`${uid}-${node.id}-desc`"
              @click="pick(node)"
            >
              <span :id="`${uid}-${node.id}`" class="text-body-large text-on-surface">
                {{ node.label }}
              </span>
              <span :id="`${uid}-${node.id}-desc`" class="text-body-medium">
                {{ node.description }}
              </span>
            </button>
          </li>
        </ul>
      </section>

      <section v-if="showCondition" :aria-labelledby="`${uid}-logic`">
        <h3 :id="`${uid}-logic`" class="px-2 py-1 text-label-large text-on-surface-variant">
          {{ t('builder.picker.logic') }}
        </h3>
        <button
          type="button"
          data-choice
          class="state-layer flex w-full flex-col items-start rounded-medium px-3 py-2.5 text-left focus-visible:bg-secondary-container"
          :aria-labelledby="`${uid}-condition`"
          :aria-describedby="`${uid}-condition-desc`"
          @click="condition"
        >
          <span :id="`${uid}-condition`" class="text-body-large text-on-surface">
            {{ t('builder.picker.condition') }}
          </span>
          <span :id="`${uid}-condition-desc`" class="text-body-medium">
            {{ t('builder.picker.conditionHint') }}
          </span>
        </button>
      </section>

      <p v-if="!groups.length && !showCondition" role="status" class="px-2 text-body-medium">
        {{ t('builder.picker.none') }}
      </p>
    </div>
  </AreaDialog>
</template>
