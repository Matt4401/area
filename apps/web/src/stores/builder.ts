import type { WorkflowError, WorkflowGraph, WorkflowResponse } from '@area/contracts';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { api, ApiError, unwrap } from '../api/client';
import type { Clip } from '../builder/clipboard';
import { emptyGraph, type EditResult, type Refusal } from '../builder/graph';

/**
 * The workflow open in the Builder (#247). Edits go through the graph guard,
 * then autosave about a second after the last one (decided in #40's grill).
 *
 * - `saved`: the server has what the user sees.
 * - `pending` / `saving`: a save is scheduled / in flight.
 * - `conflict`: someone saved in between (409); editing pauses until the user chooses.
 * - `rejected`: the workflow is enabled and the change is invalid (422); the last
 *   valid version keeps running, the errors show on their nodes.
 * - `failed`: any other error; the next edit retries.
 */
/**
 * The generated types and the contracts describe the same JSON (ADR-0017), but
 * TypeScript cannot match a recursive JSON value from one to the other.
 */
const fromApi = (response: unknown) => response as WorkflowResponse;
// openapi-fetch turns the JSON params of a request body into an impossible type.
const toApi = (graph: WorkflowGraph) => graph as never;

export type SaveState = 'saved' | 'pending' | 'saving' | 'conflict' | 'rejected' | 'failed';

export const useBuilderStore = defineStore('builder', () => {
  const id = ref<string>();
  const name = ref('');
  const graph = ref<WorkflowGraph>(emptyGraph());
  const version = ref(0);
  const enabled = ref(false);
  const valid = ref(false);
  const errors = ref<WorkflowError[]>([]);
  const state = ref<SaveState>('saved');
  /** Last edit the guard refused, for the toast. */
  const refusal = ref<Refusal>();
  /** The node whose panel is open. */
  const selected = ref<string>();
  /** The steps selected on the canvas (Shift adds), what Copy takes (#252). */
  const chosen = ref<string[]>([]);
  /** Graphs before each edit, and after each undo (#252). */
  const past = ref<WorkflowGraph[]>([]);
  const future = ref<WorkflowGraph[]>([]);
  /** Copied steps; kept when another workflow is opened, to paste them there. */
  const clip = ref<Clip>();
  let lastGroup: string | undefined;
  let lastAt = 0;
  /** Milliseconds between the last edit and the save; tests set 0. */
  const saveDelay = ref(1000);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> | undefined;

  const editable = computed(() => state.value !== 'conflict');

  function apply(response: WorkflowResponse) {
    id.value = response.id;
    name.value = response.name;
    graph.value = response.graph;
    version.value = response.version;
    enabled.value = response.enabled;
    valid.value = response.status === 'valid';
    errors.value = response.errors;
  }

  /** Opens a saved workflow, or a new empty one (created on its first edit). */
  async function open(workflowId: string | undefined, defaultName: string) {
    clearTimeout(timer);
    refusal.value = undefined;
    select(undefined);
    forget();
    state.value = 'saved';
    if (workflowId) {
      apply(
        fromApi(
          await unwrap(api.GET('/api/workflows/{id}', { params: { path: { id: workflowId } } })),
        ),
      );
      return;
    }
    id.value = undefined;
    name.value = defaultName;
    graph.value = emptyGraph();
    version.value = 0;
    enabled.value = false;
    valid.value = false;
    errors.value = [];
  }

  function schedule() {
    clearTimeout(timer);
    state.value = 'pending';
    timer = setTimeout(() => void save(), saveDelay.value);
  }

  /** Opens the panel of one node (or closes it), and makes it the only selected step. */
  function select(nodeId: string | undefined) {
    selected.value = nodeId;
    chosen.value = nodeId ? [nodeId] : [];
  }

  function forget() {
    past.value = [];
    future.value = [];
    lastGroup = undefined;
  }

  /**
   * Applies an edit unless the guard refused it. Returns whether it was applied.
   * Edits of one `group` in a row (typing in one field) undo as one step.
   */
  function edit(result: EditResult, group?: string): boolean {
    if (!editable.value) return false;
    if ('refused' in result) {
      refusal.value = result.refused;
      return false;
    }
    refusal.value = undefined;
    const now = Date.now();
    if (!group || group !== lastGroup || now - lastAt > 2000) {
      past.value.push(graph.value);
      if (past.value.length > 100) past.value.shift();
    }
    future.value = [];
    lastGroup = group;
    lastAt = now;
    graph.value = result.graph;
    schedule();
    return true;
  }

  /** Steps back through the edits; each step saves like any edit. */
  function undo(): boolean {
    if (!editable.value || !past.value.length) return false;
    future.value.push(graph.value);
    graph.value = past.value.pop()!;
    lastGroup = undefined;
    schedule();
    return true;
  }
  function redo(): boolean {
    if (!editable.value || !future.value.length) return false;
    past.value.push(graph.value);
    graph.value = future.value.pop()!;
    lastGroup = undefined;
    schedule();
    return true;
  }

  function rename(value: string) {
    const trimmed = value.trim();
    if (!editable.value || !trimmed || trimmed === name.value) return;
    name.value = trimmed;
    schedule();
  }

  async function save(): Promise<void> {
    if (inFlight) return inFlight;
    clearTimeout(timer);
    const sent = { name: name.value, graph: graph.value };
    state.value = 'saving';
    const request = send(sent);
    inFlight = request.then(() => undefined);
    const editedMeanwhile = await request;
    inFlight = undefined;
    // Edits made while the request was in flight go out in the next save.
    if (editedMeanwhile) schedule();
  }

  /** Sends one save; resolves to whether the user edited while it was in flight. */
  async function send(sent: { name: string; graph: WorkflowGraph }): Promise<boolean> {
    try {
      const body = { name: sent.name, graph: toApi(sent.graph) };
      const response = fromApi(
        id.value
          ? await unwrap(
              api.PUT('/api/workflows/{id}', {
                params: { path: { id: id.value } },
                body: { ...body, version: version.value },
              }),
            )
          : await unwrap(api.POST('/api/workflows', { body })),
      );
      const editedMeanwhile = graph.value !== sent.graph || name.value !== sent.name;
      if (!editedMeanwhile) apply(response);
      else {
        // Keep what the user typed meanwhile; take the rest from the reply.
        id.value = response.id;
        version.value = response.version;
        enabled.value = response.enabled;
        valid.value = response.status === 'valid';
        errors.value = response.errors;
      }
      state.value = 'saved';
      return editedMeanwhile;
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) state.value = 'conflict';
      else if (error instanceof ApiError && error.code === 'workflow_invalid') {
        errors.value = error.problem?.workflowErrors ?? [];
        state.value = 'rejected';
      } else state.value = 'failed';
      return false;
    }
  }

  /** After a 409: drop the local change, or save it over the newer version. */
  async function resolveConflict(keep: 'theirs' | 'mine') {
    if (!id.value) return;
    const latest = fromApi(
      await unwrap(api.GET('/api/workflows/{id}', { params: { path: { id: id.value } } })),
    );
    if (keep === 'theirs') {
      apply(latest);
      forget();
      state.value = 'saved';
      return;
    }
    version.value = latest.version;
    state.value = 'pending';
    await save();
  }

  async function setEnabled(value: boolean) {
    if (!id.value) return;
    const summary = await unwrap(
      api.PATCH('/api/workflows/{id}', {
        params: { path: { id: id.value } },
        body: { enabled: value },
      }),
    );
    enabled.value = summary.enabled;
    version.value = summary.version;
  }

  /** Saves now what is scheduled, e.g. before leaving the page. */
  async function flush() {
    if (state.value !== 'pending') return;
    clearTimeout(timer);
    await save();
  }

  return {
    id,
    name,
    graph,
    version,
    enabled,
    valid,
    errors,
    state,
    refusal,
    selected,
    chosen,
    clip,
    past,
    future,
    saveDelay,
    editable,
    open,
    edit,
    select,
    undo,
    redo,
    rename,
    save,
    flush,
    resolveConflict,
    setEnabled,
  };
});
