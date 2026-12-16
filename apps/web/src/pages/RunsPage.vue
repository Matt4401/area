<script setup lang="ts">
import type { RunNode, WorkflowLayout } from '@area/contracts';
import { AreaButton, AreaIcon } from '@area/ui';
import { useQuery } from '@tanstack/vue-query';
import {
  Background,
  Controls,
  VueFlow,
  type NodeChangeset,
  type NodeMouseEvent,
} from '@xyflow/vue';
import '@xyflow/vue/dist/style.css';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { api, unwrap } from '../api/client';
import { useRun } from '../api/runs';
import { useCatalogue } from '../builder/catalogue';
import { toFlow } from '../builder/flow';
import { between, formatDateTime, formatDuration } from '../runs/format';
import ModeSwitch from '../runs/ModeSwitch.vue';
import NodeInspector from '../runs/NodeInspector.vue';
import RerunDialog from '../runs/RerunDialog.vue';
import RunList from '../runs/RunList.vue';
import RunStatusChip from '../runs/RunStatusChip.vue';
import RunStep from '../runs/RunStep.vue';

/**
 * A workflow's runs on its canvas (#232, mock in mocks/run-history): the run list, the graph that
 * ran coloured by node status, and an inspector for the chosen node. Read-only.
 */
const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const { nodes: catalogue } = useCatalogue();

const workflowId = computed(() => String(route.params.id));
/** The run and attempt live in the URL, so a link or Back opens the same view. */
const runId = computed(() => (typeof route.query.run === 'string' ? route.query.run : undefined));
const attempt = computed(() => {
  const n = Number(route.query.attempt);
  return Number.isInteger(n) && n > 0 ? n : undefined;
});
const selected = ref<string>();
watch(runId, () => (selected.value = undefined));

const workflow = useQuery({
  queryKey: computed(() => ['workflow', workflowId.value]),
  queryFn: () =>
    unwrap(api.GET('/api/workflows/{id}', { params: { path: { id: workflowId.value } } })),
});
const run = useRun(runId, attempt);
const detail = computed(() => run.data.value);
const shown = computed(() =>
  detail.value?.attempts.find((a) => a.attempt === detail.value?.shownAttempt),
);

function openRun(id: string) {
  void router.replace({ query: { run: id } });
}
function openAttempt(value: string) {
  void router.replace({ query: { run: runId.value, attempt: value } });
}

function nameOf(nodeId: string): string {
  const node = detail.value?.graph.nodes[nodeId];
  if (!node) return nodeId;
  if (node.kind === 'condition') return t('builder.conditionTitle');
  const entry = catalogue.value.get(node.ref);
  return entry ? `${entry.label} (${entry.service.label})` : node.ref;
}

/** The graph as it ran, placed like the Builder places it; no add buttons, nothing to edit. */
const flow = computed(() => {
  const run = detail.value;
  if (!run) return { nodes: [], edges: [] };
  const layout = (workflow.data.value?.layout ?? {}) as WorkflowLayout;
  const results = new Map<string, RunNode>(run.nodes.map((n) => [n.nodeId, n]));
  const startedAt = shown.value?.startedAt;
  const { nodes, edges } = toFlow(run.graph, layout);
  return {
    nodes: nodes.flatMap((card) => {
      if (card.type !== 'step') return [];
      const result = results.get(card.id)!;
      const node = run.graph.nodes[card.id]!;
      return [
        {
          id: card.id,
          type: 'run',
          position: card.position,
          selected: selected.value === card.id,
          ariaLabel: t('runs.canvas.node', {
            name: nameOf(card.id),
            status: t(`runs.status.${result.status}`),
          }),
          data: {
            node,
            result,
            selected: selected.value === card.id,
            // Re-run failed copies the rows it reuses: they started before the attempt did.
            reused:
              shown.value?.mode === 'failed' &&
              !!result.startedAt &&
              !!startedAt &&
              result.startedAt < startedAt,
          },
        },
      ];
    }),
    edges: edges
      .filter((edge) => !edge.target.startsWith('add:'))
      .map((edge) => {
        const from = results.get(edge.source);
        const untaken =
          edge.sourceHandle !== 'next' && !!from?.branch && from.branch !== edge.sourceHandle;
        const branch = edge.sourceHandle === 'next' ? '' : t(`builder.branch.${edge.sourceHandle}`);
        return {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          sourceHandle: edge.sourceHandle,
          label: untaken ? t('runs.canvas.notTaken', { branch }) : branch,
          style: untaken ? { strokeDasharray: '6 6', opacity: 0.6 } : undefined,
        };
      }),
  };
});

// xyflow puts aria-label="Handle" on role-less divs (an axe error); handles do nothing here.
const ARIA = computed(() => ({ 'handle.ariaLabel': undefined as unknown as string }));

function onNodesChange(changes: NodeChangeset) {
  for (const change of changes.toArray())
    if (change.type === 'select' && change.selected) selected.value = change.id;
}
const onNodeClick = ({ node }: NodeMouseEvent) => (selected.value = node.id);

const duration = computed(() => {
  const ms = between(detail.value?.startedAt ?? null, detail.value?.finishedAt ?? null);
  return ms === null ? undefined : formatDuration(ms, locale.value);
});
const running = computed(() => detail.value?.status === 'running');
/** Where re-run failed resumes: the failed node of the current attempt, when it is shown. */
const failedNode = computed(() =>
  detail.value?.shownAttempt === detail.value?.attempt
    ? detail.value?.nodes.find((n) => n.status === 'failed')
    : undefined,
);
const rerunOpen = ref(false);
/** A re-run started: show its attempt, the current one. */
function onRerun() {
  void router.replace({ query: { run: runId.value } });
  selected.value = undefined;
}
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
      <h1 class="min-w-0 truncate text-title-large">{{ workflow.data.value?.name }}</h1>
      <ModeSwitch :workflow-id="workflowId" current="runs" />
    </header>

    <div class="flex min-h-0 flex-1">
      <RunList :workflow-id="workflowId" :selected="runId" @select="openRun" />

      <main id="main" tabindex="-1" class="relative flex min-w-0 flex-1 flex-col outline-none">
        <div
          v-if="detail"
          class="flex flex-wrap items-center gap-3 border-b border-outline-variant px-4 py-2.5"
        >
          <RunStatusChip :status="detail.status" />
          <label class="flex items-center gap-2 text-body-medium">
            {{ t('runs.canvas.attempt') }}
            <select
              class="rounded-small border border-outline bg-surface px-2 py-1"
              :value="detail.shownAttempt"
              @change="openAttempt(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="a in detail.attempts" :key="a.attempt" :value="a.attempt">
                {{
                  t('runs.canvas.attemptOption', {
                    n: a.attempt,
                    of: detail.attempts.length,
                    mode: t(`runs.mode.attempt.${a.mode}`),
                  })
                }}{{ a.debug ? ` · ${t('runs.canvas.debug')}` : '' }}
              </option>
            </select>
          </label>
          <span class="text-body-small text-on-surface-variant">
            {{ t('runs.canvas.version', { n: shown?.version ?? detail.version }) }} ·
            {{ formatDateTime(detail.startedAt, locale) }}
            <template v-if="duration"> · {{ duration }}</template>
          </span>
          <span role="status" class="text-body-small text-primary">
            {{ running ? t('runs.canvas.live') : '' }}
          </span>
          <span class="flex-1" />
          <AreaButton :disabled="running" @click="rerunOpen = true">
            {{ t('runs.rerun.open') }}
          </AreaButton>
        </div>
        <p
          v-if="detail?.purgedAt"
          class="border-b border-outline-variant bg-surface-container-highest px-4 py-2 text-body-small"
        >
          {{ t('runs.canvas.purged', { date: formatDateTime(detail.purgedAt, locale) }) }}
        </p>

        <p v-if="run.isError.value" role="alert" class="p-6 text-body-large text-error">
          {{ t('runs.canvas.error') }}
        </p>
        <p v-else-if="!runId" class="p-6 text-body-large text-on-surface-variant">
          {{ t('runs.canvas.pick') }}
        </p>
        <VueFlow
          v-else-if="detail"
          :key="`${detail.id}:${detail.shownAttempt}`"
          class="builder-canvas flex-1"
          :nodes="flow.nodes"
          :edges="flow.edges"
          :nodes-draggable="false"
          :nodes-connectable="false"
          :elements-selectable="true"
          :delete-key-code="null"
          :min-zoom="0.3"
          v-bind="{ ariaLabelConfig: ARIA }"
          fit-view
          :fit-view-options="{ padding: 0.15, maxZoom: 1 }"
          @nodes-change="onNodesChange"
          @node-click="onNodeClick"
        >
          <template #node-run="props"><RunStep :data="props.data" /></template>
          <Background />
          <Controls :show-interactive="false" />
        </VueFlow>
      </main>

      <NodeInspector
        v-if="detail && selected && detail.graph.nodes[selected]"
        :key="`${detail.id}:${detail.shownAttempt}:${selected}`"
        :run-id="detail.id"
        :node-id="selected"
        :attempt="detail.shownAttempt"
        :node="detail.graph.nodes[selected]!"
        :name="nameOf(selected)"
        @close="selected = undefined"
      />
    </div>

    <RerunDialog
      v-if="detail"
      v-model:open="rerunOpen"
      :workflow-id="workflowId"
      :run-id="detail.id"
      :failed-name="failedNode ? nameOf(failedNode.nodeId) : undefined"
      :can-rerun-failed="detail.status === 'failed'"
      :current-version="
        workflow.data.value?.status === 'valid' ? workflow.data.value.version : undefined
      "
      :run-version="detail.version"
      @started="onRerun"
    />
  </div>
</template>
