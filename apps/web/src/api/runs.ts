import type {
  NodeInspection,
  RerunRequest,
  RerunResponse,
  RunDetail,
  RunPage,
  RunStatus,
} from '@area/contracts';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, type MaybeRefOrGetter, toValue } from 'vue';
import { api, unwrap } from './client';

/**
 * The contract type of a response: the generated schema loses the condition's `ref: null`, so a
 * graph would not type as a WorkflowGraph (same as the Builder store's `fromApi`).
 */
const as = <T>(call: Promise<unknown>): Promise<T> => call as Promise<T>;

/** How often a running run is read again (#232): the API has no live updates yet (ADR-0024). */
export const POLL_MS = 2_000;
/** How often an open runs view or Builder looks for a new run while none is running. */
export const WATCH_MS = 5_000;

const pollWhile = (running: boolean) => (running ? POLL_MS : WATCH_MS);

export const runsKey = (workflowId: string) => ['runs', workflowId] as const;
export const runKey = (runId: string) => ['run', runId] as const;

/** A workflow's runs, newest first, one page at a time (`fetchNextPage` for older ones). */
export const useRuns = (
  workflowId: MaybeRefOrGetter<string>,
  status: MaybeRefOrGetter<RunStatus | undefined>,
) =>
  useInfiniteQuery({
    queryKey: computed(() => [...runsKey(toValue(workflowId)), toValue(status) ?? 'all']),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }): Promise<RunPage> =>
      unwrap(
        api.GET('/api/workflows/{id}/runs', {
          params: {
            path: { id: toValue(workflowId) },
            query: { cursor: pageParam, status: toValue(status), limit: 20 },
          },
        }),
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    // A run that starts while the page is open shows up on its own, then is followed closely.
    refetchInterval: (query) =>
      pollWhile(!!query.state.data?.pages[0]?.items.some((run) => run.status === 'running')),
  });

/** The newest run of a workflow, watched so the Builder sees a run start and progress. */
export const useLatestRun = (workflowId: MaybeRefOrGetter<string | undefined>) =>
  useQuery({
    queryKey: computed(() => [...runsKey(toValue(workflowId) ?? ''), 'latest']),
    enabled: computed(() => !!toValue(workflowId)),
    queryFn: async () => {
      const page = await unwrap(
        api.GET('/api/workflows/{id}/runs', {
          params: { path: { id: toValue(workflowId)! }, query: { limit: 1 } },
        }),
      );
      return page.items[0] ?? null;
    },
    refetchInterval: (query) => pollWhile(query.state.data?.status === 'running'),
  });

/** A run and the nodes of one attempt; read again every 2 s while it runs. */
export const useRun = (
  runId: MaybeRefOrGetter<string | undefined>,
  attempt: MaybeRefOrGetter<number | undefined>,
) =>
  useQuery({
    queryKey: computed(() => [...runKey(toValue(runId) ?? ''), toValue(attempt) ?? 'current']),
    enabled: computed(() => !!toValue(runId)),
    queryFn: () =>
      as<RunDetail>(
        unwrap(
          api.GET('/api/runs/{id}', {
            params: { path: { id: toValue(runId)! }, query: { attempt: toValue(attempt) } },
          }),
        ),
      ),
    refetchInterval: (query) => (query.state.data?.status === 'running' ? POLL_MS : false),
  });

/** Everything about one node of one attempt; read again while that node is not over. */
export const useNodeInspection = (
  runId: MaybeRefOrGetter<string | undefined>,
  nodeId: MaybeRefOrGetter<string | undefined>,
  attempt: MaybeRefOrGetter<number | undefined>,
) =>
  useQuery({
    queryKey: computed(() => [
      ...runKey(toValue(runId) ?? ''),
      'node',
      toValue(nodeId) ?? '',
      toValue(attempt) ?? 'current',
    ]),
    enabled: computed(() => !!toValue(runId) && !!toValue(nodeId)),
    queryFn: (): Promise<NodeInspection> =>
      unwrap(
        api.GET('/api/runs/{id}/nodes/{nodeId}', {
          params: {
            path: { id: toValue(runId)!, nodeId: toValue(nodeId)! },
            query: { attempt: toValue(attempt) },
          },
        }),
      ),
    refetchInterval: (query) =>
      query.state.data?.status === 'running' || query.state.data?.status === 'pending'
        ? POLL_MS
        : false,
  });

/** Starts the next attempt; the run and the list are read again at once. */
export function useRerun(workflowId: MaybeRefOrGetter<string>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ runId, body }: { runId: string; body: RerunRequest }): Promise<RerunResponse> =>
      unwrap(api.POST('/api/runs/{id}/rerun', { params: { path: { id: runId } }, body })),
    onSuccess: async (_, { runId }) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: runKey(runId) }),
        client.invalidateQueries({ queryKey: runsKey(toValue(workflowId)) }),
      ]);
    },
  });
}
