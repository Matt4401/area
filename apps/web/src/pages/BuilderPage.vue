<script setup lang="ts">
import { AreaButton, AreaDialog, AreaIcon, AreaIconButton, AreaSwitch } from '@area/ui';
import { Background, Controls, VueFlow, type Connection, type NodeChangeset } from '@xyflow/vue';
import '@xyflow/vue/dist/style.css';
import { computed, nextTick, onBeforeUnmount, provide, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';
import BuilderAdd from '../builder/BuilderAdd.vue';
import BuilderLink from '../builder/BuilderLink.vue';
import BuilderPanel from '../builder/BuilderPanel.vue';
import BuilderStep from '../builder/BuilderStep.vue';
import ConditionPanel from '../builder/ConditionPanel.vue';
import LinkDialog from '../builder/LinkDialog.vue';
import ShortcutsDialog from '../builder/ShortcutsDialog.vue';
import { useLiveRun } from '../runs/live';
import LiveRunBar from '../runs/LiveRunBar.vue';
import ModeSwitch from '../runs/ModeSwitch.vue';
import { useCatalogue, type CatalogueNode } from '../builder/catalogue';
import { copy, paste } from '../builder/clipboard';
import { BUILDER } from '../builder/context';
import { layoutOf, placesOf, tidyLayout, toFlow, type Position, type Wire } from '../builder/flow';
import {
  changeRef,
  connect,
  hasCondition,
  insert,
  pointers,
  remove,
  setTrigger,
  successors,
  type Branch,
  type Slot,
} from '../builder/graph';
import { shortcutFor } from '../builder/shortcuts';
import NodePicker from '../builder/NodePicker.vue';
import { defaultsOf } from '../builder/params';
import { useBuilderStore } from '../stores/builder';

/** The Builder (#247, mock in mocks/builder-canvas): a canvas on @xyflow/vue (ADR-0003). */
const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const store = useBuilderStore();
const { nodes: catalogue } = useCatalogue();

const loadError = ref(false);
/** The canvas mounts once the graph is there, so its first fit-to-view sees every node. */
const loaded = ref(false);
/**
 * The store outlives the page, so opening the page always loads again: the
 * canvas mounts and changes made elsewhere show up (#365). Only the URL
 * following a first save (a new workflow gets its id) keeps what is on screen.
 */
async function load(reopened = false) {
  const id = typeof route.params.id === 'string' ? route.params.id : undefined;
  if (!reopened && id && id === store.id) return;
  loadError.value = false;
  loaded.value = false;
  try {
    await store.open(id, t('builder.untitled'));
    loaded.value = true;
  } catch {
    loadError.value = true;
  }
}
watch(
  () => route.params.id,
  () => load(),
);
void load(true);
// A new workflow gets its id from its first save: put it in the URL.
watch(
  () => store.id,
  (id) => {
    if (id && route.name === 'workflow-new')
      void router.replace({ name: 'workflow', params: { id } });
  },
);

/** Where steps are while the mouse drags them; saved in the layout when it lets go (#253). */
const dragged = ref(new Map<string, Position>());
/** A run of this workflow going on now: its steps light up on the canvas as they run. */
const live = useLiveRun(() => store.id);
const flow = computed(() => {
  const { nodes, edges } = toFlow(store.graph, store.layout);
  // The selection lives in the store: the panel and the canvas show the same node.
  // Steps and wires are named for screen readers, not by their ids.
  return {
    nodes: nodes.map((node) =>
      node.type === 'step'
        ? {
            ...node,
            position: dragged.value.get(node.id) ?? node.position,
            selected: store.chosen.includes(node.id),
            ariaLabel: live.statuses.value.has(node.id)
              ? t('runs.canvas.node', {
                  name: nameOf(node.id),
                  status: t(`runs.status.${live.statuses.value.get(node.id)}`),
                })
              : nameOf(node.id),
            data: { ...node.data, run: live.statuses.value.get(node.id) },
          }
        : node,
    ),
    edges: edges.map((edge) => ({
      ...edge,
      ...runPath(edge.source, edge.target),
      ariaLabel: edge.target.startsWith('add:')
        ? t('builder.wireEnd', { from: nameOf(edge.source), branch: branchName(edge.sourceHandle) })
        : t('builder.wire', {
            from: nameOf(edge.source),
            to: nameOf(edge.target),
            branch: branchName(edge.sourceHandle),
          }),
    })),
  };
});
/** A wire the live run went through, and the one into the step it is on, which moves. */
function runPath(source: string, target: string) {
  const from = live.statuses.value.get(source);
  const to = live.statuses.value.get(target);
  if (from !== 'succeeded' || !to || to === 'pending' || to === 'skipped' || to === 'canceled')
    return {};
  return { class: 'run-path', animated: to === 'running' };
}
const branchName = (branch: Branch) =>
  branch === 'next' ? '' : ` (${t(`builder.branch.${branch}`)})`;
/** The node whose panel is open: its parameters, or a condition's rules. */
const panelNode = computed(() =>
  store.selected && store.graph.nodes[store.selected] ? store.selected : undefined,
);
const panelIsCondition = computed(
  () => !!panelNode.value && store.graph.nodes[panelNode.value]?.kind === 'condition',
);
/**
 * The nodes are a one-way prop, so xyflow only asks for selection changes (a
 * click, Enter on a focused node, Shift to add one, a click on the empty
 * canvas): apply them here. One selected step opens its panel; several are
 * what Copy takes (#252).
 */
function onNodesChange(changes: NodeChangeset) {
  const all = changes.toArray();
  onMoved(all);
  const selects = all.filter((change) => change.type === 'select');
  if (!selects.length) return;
  const chosen = new Set(store.chosen);
  for (const change of selects)
    if (change.selected && store.graph.nodes[change.id]) chosen.add(change.id);
    else chosen.delete(change.id);
  store.chosen = [...chosen];
  store.selected = store.chosen.length === 1 ? store.chosen[0] : undefined;
}
/**
 * A drag (or Alt + arrows) moves steps: follow it, then save every step's place
 * when it ends, so the layout reloads as seen. One drag undoes in one step.
 */
function onMoved(changes: ReturnType<NodeChangeset['toArray']>) {
  let ended = false;
  for (const change of changes) {
    if (change.type !== 'position' || !store.graph.nodes[change.id]) continue;
    if (change.position) dragged.value.set(change.id, { ...change.position });
    if (!change.dragging) ended = true;
  }
  if (!ended || !dragged.value.size) return;
  const places = placesOf(store.graph, store.layout);
  const layout = layoutOf(store.graph, (id) => dragged.value.get(id) ?? places.get(id));
  const moved = [...dragged.value.keys()].sort().join(',');
  dragged.value = new Map();
  store.move(layout, `move:${moved}`);
}
/** "Tidy up": every step back to its dagre place, undoable like any move. */
function tidy() {
  if (store.move(tidyLayout(store.graph))) announce(t('builder.announce.tidied'));
}
// xyflow puts aria-label="Handle" on role-less divs (an axe error). Handles are a
// mouse shortcut for wires; the keyboard has the L shortcut (#251).
const ARIA = computed(() => ({
  'handle.ariaLabel': undefined as unknown as string,
  'node.a11yDescription.default': t('builder.keys.nodeHint'),
}));

function nameOf(nodeId: string): string {
  const node = store.graph.nodes[nodeId];
  if (!node) return nodeId;
  if (node.kind === 'condition') return t('builder.conditionTitle');
  const entry = catalogue.value.get(node.ref);
  return entry ? `${entry.label} (${entry.service.label})` : node.ref;
}

/** What the picker is open for: a slot to fill (`null`: the trigger), or a node to change. */
type Chooser = { slot: Slot | null } | { change: string };
const chooser = ref<Chooser>();
const chooserOpen = computed({
  get: () => chooser.value !== undefined,
  set: (value) => {
    if (!value) chooser.value = undefined;
  },
});
const forAction = computed(() => {
  const open = chooser.value;
  return !!open && ('change' in open ? open.change === 'trigger' : open.slot === null);
});
const chooserTitle = computed(() => {
  const open = chooser.value;
  if (open && 'change' in open)
    return t(forAction.value ? 'builder.picker.changeAction' : 'builder.picker.changeReaction');
  return t(forAction.value ? 'builder.picker.triggerTitle' : 'builder.picker.title');
});

/** What the last action did, for screen readers ("Send a message added after Trigger"). */
const announced = ref('');
function announce(text: string) {
  announced.value = '';
  void nextTick(() => (announced.value = text));
}
/** Moves focus to a step on the canvas once it is drawn. */
async function focusNode(id: string | undefined) {
  if (!id) return;
  await nextTick();
  document.querySelector<HTMLElement>(`.vue-flow__node[data-id="${id}"]`)?.focus();
}

/** The step before each step, from its pointers. */
const parents = computed(() => {
  const map = new Map<string, string>();
  for (const [id, node] of Object.entries(store.graph.nodes))
    for (const to of successors(node)) map.set(to, id);
  return map;
});

function removeNode(nodeId: string) {
  const name = nameOf(nodeId);
  const before = parents.value.get(nodeId);
  if (!store.edit(remove(store.graph, nodeId))) return;
  if (store.chosen.includes(nodeId)) store.select(undefined);
  announce(t('builder.announce.removed', { name }));
  void focusNode(before ?? 'trigger');
}
function closePanel() {
  const id = store.selected;
  store.select(undefined);
  void focusNode(id);
}

/** Where a new step goes from a node: after it, or the first empty branch of a condition. */
function slotAfter(nodeId: string): Slot {
  const node = store.graph.nodes[nodeId];
  if (node?.kind !== 'condition') return { from: nodeId, branch: 'next' };
  return { from: nodeId, branch: node.then !== null && node.else === null ? 'else' : 'then' };
}

const linking = ref<string>();
const linkOpen = computed({
  get: () => linking.value !== undefined,
  set: (value) => {
    if (!value) linking.value = undefined;
  },
});
function onLinked(from: string, _branch: Branch, to: string | null) {
  announce(
    to
      ? t('builder.announce.linked', { from: nameOf(from), to: nameOf(to) })
      : t('builder.announce.unlinked', { from: nameOf(from) }),
  );
}
const helpOpen = ref(false);

/** Undo and redo (#252); the restored graph is saved like any edit. */
function undo() {
  if (store.undo()) announce(t('builder.announce.undone'));
}
function redo() {
  if (store.redo()) announce(t('builder.announce.redone'));
}
/** Copies the selected steps, or the focused one. */
function copySteps(focused: string | undefined) {
  const ids = store.chosen.length ? store.chosen : focused ? [focused] : [];
  const clip = copy(store.graph, ids);
  if (!clip) return;
  store.clip = clip;
  announce(t('builder.announce.copied', clip.steps.length));
}
/** Pastes after the focused step, or after the selected one. */
function pasteSteps(focused: string | undefined) {
  const at = focused ?? store.selected;
  if (!store.clip || !at || !store.graph.nodes[at]) return;
  const result = paste(store.graph, store.clip, slotAfter(at));
  if (!store.edit(result) || !result.ids) return;
  store.chosen = result.ids;
  store.selected = result.ids.length === 1 ? result.ids[0] : undefined;
  const n = result.ids.length;
  announce(t('builder.announce.pasted', { n, after: nameOf(at) }, n));
  void focusNode(result.ids[0]);
}

/**
 * Keyboard on the canvas (#251). Which key does what is in builder/shortcuts.ts,
 * which the help lists too; this runs each action. Enter selects a step (xyflow).
 */
function onCanvasKey(event: KeyboardEvent) {
  const element = event.target as HTMLElement;
  const onStep = !!element.classList?.contains('vue-flow__node-step');
  // Arrows follow the wires; xyflow would move a selected step: keep the key from it.
  // Alt + arrows is left to xyflow, which moves the selected steps (#253).
  if (onStep && event.key.startsWith('Arrow') && !event.altKey) event.stopPropagation();
  if (element.closest?.('input, textarea, select, [contenteditable]')) return;
  const id = onStep ? element.dataset.id : undefined;
  const node = id ? store.graph.nodes[id] : undefined;
  const action = shortcutFor(event, !!node);
  if (!action) return;
  event.preventDefault();
  switch (action) {
    case 'help':
      helpOpen.value = true;
      return;
    case 'undo':
      return undo();
    case 'redo':
      return redo();
    case 'copy':
      return copySteps(id);
    case 'paste':
      if (store.editable) pasteSteps(id);
      return;
  }
  if (!id || !node) return;
  switch (action) {
    case 'arrows': {
      const [first, second] = pointers(node).map(([, to]) => to);
      if (event.key === 'ArrowRight') void focusNode(first ?? second ?? undefined);
      else if (event.key === 'ArrowDown') void focusNode(second ?? first ?? undefined);
      else void focusNode(parents.value.get(id));
      return;
    }
    case 'add':
      if (store.editable) chooser.value = { slot: slotAfter(id) };
      return;
    case 'link':
      if (store.editable) linking.value = id;
      return;
    case 'delete':
      if (store.editable) removeNode(id);
  }
}
provide(BUILDER, {
  insert: (slot) => (chooser.value = { slot }),
  remove: removeNode,
  select: (nodeId) => store.select(nodeId),
  change: (nodeId) => (chooser.value = { change: nodeId }),
  nameOf,
});

/** The picker chose a node: set the trigger, insert a step or replace one, then show its form. */
function pick(node: CatalogueNode) {
  const open = chooser.value;
  if (!open) return;
  const params = defaultsOf(node.descriptor);
  if ('change' in open) {
    store.edit({ graph: changeRef(store.graph, open.change, node.id, params) });
    store.select(open.change);
  } else if (open.slot === null) {
    if (store.edit({ graph: setTrigger(store.graph, node.id, params) })) store.select('trigger');
  } else {
    const result = insert(store.graph, open.slot, { kind: 'reaction', ref: node.id, params });
    if (store.edit(result) && result.id) {
      store.select(result.id);
      announce(
        t('builder.announce.added', { name: nameOf(result.id), after: nameOf(open.slot.from) }),
      );
    }
  }
}
function addCondition() {
  const open = chooser.value;
  if (open && 'slot' in open && open.slot) {
    const result = insert(store.graph, open.slot, { kind: 'condition' });
    if (store.edit(result) && result.id) {
      store.select(result.id);
      announce(
        t('builder.announce.added', { name: nameOf(result.id), after: nameOf(open.slot.from) }),
      );
    }
  }
}
function onConnect(connection: Connection) {
  if (connection.target.startsWith('add:')) return;
  const branch = (connection.sourceHandle ?? 'next') as Branch;
  store.edit(connect(store.graph, { from: connection.source, branch }, connection.target));
}

const stateText = computed(() => t(`builder.state.${store.state}`));
const conflictOpen = computed({ get: () => store.state === 'conflict', set: () => {} });

// Leaving saves what is scheduled; closing the tab with unsaved work asks first.
onBeforeRouteLeave(() => store.flush());
const beforeUnload = (event: BeforeUnloadEvent) => {
  if (store.state === 'pending' || store.state === 'saving') event.preventDefault();
};
window.addEventListener('beforeunload', beforeUnload);
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload));
</script>

<template>
  <div class="flex h-dvh flex-col bg-surface text-on-surface">
    <header class="flex h-16 shrink-0 items-center gap-3 border-b border-outline-variant px-4">
      <RouterLink
        :to="{ name: 'workflows' }"
        :aria-label="t('builder.back')"
        class="state-layer grid size-10 place-items-center rounded-full text-on-surface-variant"
      >
        <AreaIcon name="arrowBack" />
      </RouterLink>
      <input
        :value="store.name"
        :aria-label="t('builder.name')"
        :disabled="!store.editable"
        maxlength="100"
        class="min-w-0 rounded-small border border-transparent bg-transparent px-2 py-1 text-title-large hover:border-outline-variant focus:border-primary focus:outline-none"
        @change="store.rename(($event.target as HTMLInputElement).value)"
      />
      <ModeSwitch v-if="store.id" :workflow-id="store.id" current="edit" />
      <span role="status" class="shrink-0 text-body-small text-on-surface-variant">
        {{ stateText }}
      </span>
      <span class="flex-1" />
      <AreaIconButton
        icon="undo"
        :label="t('builder.undo')"
        :disabled="!store.editable || !store.past.length"
        @click="undo"
      />
      <AreaIconButton
        icon="redo"
        :label="t('builder.redo')"
        :disabled="!store.editable || !store.future.length"
        @click="redo"
      />
      <AreaIconButton
        icon="accountTree"
        :label="t('builder.tidy')"
        :disabled="!store.editable || !store.graph.nodes.trigger"
        @click="tidy"
      />
      <AreaIconButton icon="keyboard" :label="t('builder.keys.title')" @click="helpOpen = true" />
      <span
        class="hidden rounded-small border border-outline-variant px-2.5 py-1 text-label-medium text-on-surface-variant min-[600px]:inline"
      >
        {{ store.valid ? t('builder.valid') : t('builder.draft', store.errors.length) }}
      </span>
      <AreaSwitch
        :label="t('builder.enabled')"
        :model-value="store.enabled"
        :disabled="!store.id || (!store.valid && !store.enabled) || !store.editable"
        @update:model-value="(value: boolean) => store.setEnabled(value)"
      />
    </header>

    <LiveRunBar
      v-if="store.id && live.run.value"
      :workflow-id="store.id"
      :run="live.run.value"
      @dismiss="live.dismiss"
    />

    <div class="relative flex min-h-0 flex-1">
      <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -- shortcuts of the focused step, see onCanvasKey -->
      <main
        id="main"
        tabindex="-1"
        class="relative flex-1 outline-none"
        @keydown.capture="onCanvasKey"
      >
        <div
          v-if="loadError"
          role="alert"
          class="flex flex-col items-start gap-3 p-6 text-body-large"
        >
          <p class="text-error">{{ t('builder.loadError') }}</p>
          <AreaButton variant="tonal" @click="load">{{ t('common.retry') }}</AreaButton>
        </div>
        <VueFlow
          v-else-if="loaded"
          class="builder-canvas"
          :nodes="flow.nodes"
          :edges="flow.edges"
          :nodes-draggable="store.editable"
          :node-drag-threshold="4"
          :nodes-connectable="store.editable"
          :delete-key-code="null"
          multi-selection-key-code="Shift"
          :min-zoom="0.3"
          v-bind="{ ariaLabelConfig: ARIA }"
          fit-view
          :fit-view-options="{ padding: 0.15, maxZoom: 1 }"
          @connect="onConnect"
          @nodes-change="onNodesChange"
        >
          <template #node-step="props"><BuilderStep :data="props.data" /></template>
          <template #node-add="props"><BuilderAdd :data="props.data" /></template>
          <template #edge-link="props">
            <BuilderLink v-bind="props" :data="props.data as Wire['data']" />
          </template>
          <Background />
          <Controls :show-interactive="false" />
        </VueFlow>

        <div
          v-if="store.refusal"
          role="alert"
          class="absolute bottom-5 left-1/2 flex max-w-[90%] -translate-x-1/2 items-center gap-4 rounded-small bg-inverse-surface px-4 py-3 text-body-medium text-inverse-on-surface"
        >
          {{ t(`builder.refused.${store.refusal}`) }}
          <button
            type="button"
            class="text-label-large text-inverse-primary"
            @click="store.refusal = undefined"
          >
            {{ t('builder.dismiss') }}
          </button>
        </div>
        <p
          v-if="store.state === 'rejected'"
          role="alert"
          class="absolute top-4 left-1/2 max-w-[90%] -translate-x-1/2 rounded-medium bg-error-container px-4 py-3 text-body-medium text-on-error-container"
        >
          {{ t('builder.rejected') }}
        </p>
        <p role="status" class="sr-only">{{ announced }}</p>
      </main>
      <ConditionPanel
        v-if="panelNode && panelIsCondition"
        :node-id="panelNode"
        @close="closePanel"
        @remove="removeNode(panelNode!)"
      />
      <BuilderPanel
        v-else-if="panelNode"
        :node-id="panelNode"
        @close="closePanel"
        @change="chooser = { change: panelNode! }"
        @remove="removeNode(panelNode!)"
      />
    </div>

    <NodePicker
      v-model:open="chooserOpen"
      :kind="forAction ? 'action' : 'reaction'"
      :title="chooserTitle"
      :allow-condition="
        !!chooser && 'slot' in chooser && !!chooser.slot && !hasCondition(store.graph)
      "
      @pick="pick"
      @condition="addCondition"
    />
    <LinkDialog
      v-if="linking"
      v-model:open="linkOpen"
      :node-id="linking"
      :name-of="nameOf"
      @changed="onLinked"
    />
    <ShortcutsDialog v-model:open="helpOpen" />
    <AreaDialog
      v-model:open="conflictOpen"
      :title="t('builder.conflict.title')"
      :description="t('builder.conflict.body')"
      :close-label="t('builder.conflict.theirs')"
    >
      <template #actions>
        <AreaButton variant="text" @click="store.resolveConflict('theirs')">
          {{ t('builder.conflict.theirs') }}
        </AreaButton>
        <AreaButton variant="text" @click="store.resolveConflict('mine')">
          {{ t('builder.conflict.mine') }}
        </AreaButton>
      </template>
    </AreaDialog>
  </div>
</template>

<style>
/* xyflow's look, on the design tokens (ADR-0015). */
.builder-canvas {
  --xy-background-color: var(--md-sys-color-surface-container-lowest);
  --xy-background-pattern-color: var(--md-sys-color-outline-variant);
  --xy-edge-stroke: var(--md-sys-color-outline);
  --xy-handle-background-color: var(--md-sys-color-surface);
  --xy-handle-border-color: var(--md-sys-color-outline);
  --xy-controls-button-background-color: var(--md-sys-color-surface-container-high);
  --xy-controls-button-color: var(--md-sys-color-on-surface-variant);
  --xy-attribution-background-color: transparent;
}
.builder-canvas .run-path path.vue-flow__edge-path {
  stroke: var(--md-sys-color-primary-container);
  stroke-width: 2.5;
}
.builder-canvas .vue-flow__node {
  background: transparent;
  border: 0;
  padding: 0;
  width: auto;
}
</style>
