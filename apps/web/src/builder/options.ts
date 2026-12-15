import type { ParamDescriptor } from '@area/contracts';
import { useQuery } from '@tanstack/vue-query';
import { computed, type MaybeRefOrGetter, toValue } from 'vue';
import { api, ApiError, unwrap } from '../api/client';
import type { Params } from './graph';

/**
 * The choices of a dynamic select (#170, served since #234): fetched by the
 * connector from the user's own account, with the values of the params it
 * `dependsOn`. The server never caches them; here they live in memory while
 * the form is open, and are not refetched on focus (30 lists a minute per user).
 */
export type OptionsState =
  | { status: 'static' }
  /** A param it depends on has no plain value yet. */
  | { status: 'waiting'; missing: string[] }
  | { status: 'loading' }
  | { status: 'ready'; options: { value: string; label: string }[] }
  /** Connect or reconnect the service to get the list. */
  | { status: 'not_connected' | 'connection_revoked' }
  /** The connector is down or slow, or too many lists were asked: try again. */
  | { status: 'failed' };

const isReference = (value: unknown) =>
  typeof value === 'string' && /^\{\{[^{}]*\}\}$/.test(value.trim());

export function useParamOptions(
  ref: MaybeRefOrGetter<string>,
  param: MaybeRefOrGetter<ParamDescriptor>,
  params: MaybeRefOrGetter<Params>,
) {
  const dynamic = computed(() => {
    const p = toValue(param);
    return p.type === 'select' && 'source' in p ? p : undefined;
  });
  /** The values it depends on, or the keys still missing one. */
  const inputs = computed(() => {
    const values: Record<string, string> = {};
    const missing: string[] = [];
    for (const key of dynamic.value?.dependsOn ?? []) {
      const value = toValue(params)[key];
      // A `{{ }}` value is only known when the workflow runs: it cannot pick a list now.
      if (typeof value === 'string' && value !== '' && !isReference(value)) values[key] = value;
      else missing.push(key);
    }
    return { values, missing };
  });

  const query = useQuery({
    queryKey: computed(() => [
      'param-options',
      toValue(ref),
      toValue(param).key,
      inputs.value.values,
    ]),
    queryFn: () =>
      unwrap(
        api.POST('/api/catalog/nodes/{ref}/params/{key}/options', {
          params: { path: { ref: toValue(ref), key: toValue(param).key } },
          body: { values: inputs.value.values },
        }),
      ),
    enabled: computed(() => !!dynamic.value && inputs.value.missing.length === 0),
    retry: false,
    refetchOnWindowFocus: false,
  });

  const state = computed<OptionsState>(() => {
    if (!dynamic.value) return { status: 'static' };
    if (inputs.value.missing.length) return { status: 'waiting', missing: inputs.value.missing };
    if (query.data.value) return { status: 'ready', options: query.data.value.options };
    const error = query.error.value;
    if (error instanceof ApiError) {
      if (error.code === 'not_connected' || error.code === 'connection_revoked')
        return { status: error.code };
      if (error.code === 'dependency_missing')
        return { status: 'waiting', missing: dynamic.value.dependsOn ?? [] };
    }
    if (error) return { status: 'failed' };
    return { status: 'loading' };
  });

  return { state, retry: () => query.refetch() };
}
