import type { NodeStatus, RunDetail, RunNode, WorkflowGraph } from '@area/contracts';
import { computed, onScopeDispose, ref, watch, type MaybeRefOrGetter, toValue } from 'vue';
import { useI18n } from 'vue-i18n';
import { useLatestRun, useRun } from '../api/runs';
import { useCatalogue } from '../builder/catalogue';

/** A node of a graph in words: "Send a message (Discord)", or "Condition". */
export function useNodeName() {
  const { t } = useI18n();
  const { nodes } = useCatalogue();
  return (graph: WorkflowGraph | undefined, nodeId: string): string => {
    const node = graph?.nodes[nodeId];
    if (!node) return nodeId;
    if (node.kind === 'condition') return t('builder.conditionTitle');
    const entry = nodes.value.get(node.ref);
    return entry ? `${entry.label} (${entry.service.label})` : node.ref;
  };
}

/** Where a run is: steps over, steps it will take, and the step it is on (or waits for). */
export interface Progress {
  done: number;
  total: number;
  /** The step being run, or the next one when it waits in a queue; none once the run is over. */
  current?: RunNode;
}

/** Skipped and canceled steps never run, so they do not count. */
export function progressOf(run: RunDetail): Progress {
  const steps = run.nodes.filter((n) => n.status !== 'skipped' && n.status !== 'canceled');
  const done = steps.filter((n) => n.status === 'succeeded' || n.status === 'failed').length;
  const current =
    run.status === 'running'
      ? (steps.find((n) => n.status === 'running') ?? steps.find((n) => n.status === 'pending'))
      : undefined;
  return { done, total: steps.length, current };
}

/** The time, every second while `active` holds, for a live "for 12 s". */
export function useNow(active: MaybeRefOrGetter<boolean>) {
  const now = ref(Date.now());
  let timer: ReturnType<typeof setInterval> | undefined;
  watch(
    () => toValue(active),
    (on) => {
      clearInterval(timer);
      timer = undefined;
      now.value = Date.now();
      if (on) timer = setInterval(() => (now.value = Date.now()), 1_000);
    },
    { immediate: true },
  );
  onScopeDispose(() => clearInterval(timer));
  return now;
}

/**
 * The run the Builder shows on its canvas: the newest one while it runs, then its outcome until
 * dismissed. A run that was already over when the Builder opened is not shown.
 */
export function useLiveRun(workflowId: MaybeRefOrGetter<string | undefined>) {
  const latest = useLatestRun(workflowId);
  /** Runs seen running here: their outcome is worth showing when they end. */
  const seen = ref(new Set<string>());
  const dismissed = ref<string>();
  watch(
    () => latest.data.value,
    (run) => {
      if (run?.status === 'running') seen.value = new Set(seen.value).add(run.id);
    },
  );
  const runId = computed(() => {
    const run = latest.data.value;
    return run && seen.value.has(run.id) && dismissed.value !== run.id ? run.id : undefined;
  });
  const detail = useRun(runId, undefined);
  const run = computed(() =>
    runId.value && detail.data.value?.id === runId.value ? detail.data.value : undefined,
  );
  // The list says a run ended before the detail does: read it once more for its last state.
  watch(
    () => latest.data.value?.status,
    (status) => {
      if (runId.value && status !== 'running') void detail.refetch();
    },
  );
  const statuses = computed(
    () => new Map<string, NodeStatus>(run.value?.nodes.map((n) => [n.nodeId, n.status]) ?? []),
  );
  return {
    run,
    statuses,
    dismiss: () => (dismissed.value = runId.value),
  };
}
