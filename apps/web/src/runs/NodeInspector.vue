<script setup lang="ts">
import type { WorkflowNode } from '@area/contracts';
import { AreaIconButton } from '@area/ui';
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useNodeInspection } from '../api/runs';
import { between, formatDuration, formatTime } from './format';
import PayloadView from './PayloadView.vue';
import RunStatusChip from './RunStatusChip.vue';

/**
 * Everything about one node of one attempt (#232): input, output, a condition's rules, the
 * error with every try, and the debug logs. Every value is shown as text.
 */
const { runId, nodeId, attempt, node, name } = defineProps<{
  runId: string;
  nodeId: string;
  attempt: number;
  node: WorkflowNode;
  /** The node's name, as the canvas says it. */
  name: string;
}>();
const emit = defineEmits<{ close: [] }>();

const { t, locale } = useI18n();
const inspection = useNodeInspection(
  () => runId,
  () => nodeId,
  () => attempt,
);
const data = computed(() => inspection.data.value);

type Tab = 'input' | 'output' | 'decision' | 'error' | 'logs';
const tabs = computed<Tab[]>(() =>
  node.kind === 'condition'
    ? ['decision', 'error', 'logs']
    : node.kind === 'trigger'
      ? ['output', 'logs']
      : ['input', 'output', 'error', 'logs'],
);
/** Opens where the answer is: a failure on its error, a condition on its rules. */
const tab = ref<Tab>('output');
watch(
  () => [nodeId, data.value?.status] as const,
  ([, status]) => {
    tab.value =
      status === 'failed' ? 'error' : node.kind === 'condition' ? 'decision' : tabs.value[0]!;
  },
  { immediate: true },
);

const tabList = ref<HTMLElement>();
/** Arrow keys move between tabs (WAI-ARIA tabs pattern). */
async function onTabKey(event: KeyboardEvent) {
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
  if (!step) return;
  event.preventDefault();
  const list = tabs.value;
  tab.value = list[(list.indexOf(tab.value) + step + list.length) % list.length]!;
  await nextTick();
  tabList.value?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
}

const duration = computed(() => {
  const ms = between(data.value?.startedAt ?? null, data.value?.finishedAt ?? null);
  return ms === null ? undefined : formatDuration(ms, locale.value);
});
const noOutput = computed(() =>
  data.value?.status === 'succeeded'
    ? t('runs.inspector.emptyOutput')
    : t('runs.inspector.noOutput'),
);
const operator = (op: string) => t(`builder.condition.op.${op}`);
const show = (value: unknown) => (value === undefined ? '—' : JSON.stringify(value));
</script>

<template>
  <aside
    class="flex w-96 shrink-0 flex-col gap-3 overflow-y-auto border-l border-outline-variant bg-surface-container-low p-4"
    :aria-label="t('runs.inspector.title', { name })"
  >
    <div class="flex items-start gap-2">
      <h2 class="flex-1 text-title-medium">{{ name }}</h2>
      <AreaIconButton icon="close" :label="t('runs.inspector.close')" @click="emit('close')" />
    </div>
    <div
      v-if="data"
      class="flex flex-wrap items-center gap-2 text-body-small text-on-surface-variant"
    >
      <RunStatusChip :status="data.status" />
      <span>{{ t('runs.list.attempt', { n: data.attempt }) }}</span>
      <span v-if="data.startedAt">{{ formatTime(data.startedAt, locale) }}</span>
      <span v-if="duration">· {{ duration }}</span>
    </div>
    <p v-if="inspection.isError.value" role="alert" class="text-body-medium text-error">
      {{ t('runs.inspector.error') }}
    </p>

    <template v-if="data">
      <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions, vuejs-accessibility/interactive-supports-focus -- arrow keys of the tablist; its tabs take the focus (roving tabindex) -->
      <div
        ref="tabList"
        role="tablist"
        class="flex flex-wrap gap-1 border-b border-outline-variant"
        @keydown="onTabKey"
      >
        <button
          v-for="id of tabs"
          :id="`tab-${id}`"
          :key="id"
          type="button"
          role="tab"
          :aria-selected="tab === id"
          :aria-controls="`panel-${id}`"
          :tabindex="tab === id ? 0 : -1"
          class="state-layer border-b-3 px-3 py-2 text-title-small"
          :class="tab === id ? 'border-primary text-primary' : 'border-transparent'"
          @click="tab = id"
        >
          {{ t(`runs.inspector.tabs.${id}`) }}
        </button>
      </div>

      <div :id="`panel-${tab}`" role="tabpanel" :aria-labelledby="`tab-${tab}`" tabindex="0">
        <PayloadView
          v-if="tab === 'input'"
          :payload="data.input"
          :purged-at="data.purgedAt"
          :empty="t('runs.inspector.noInput')"
        />
        <PayloadView
          v-else-if="tab === 'output'"
          :payload="data.output"
          :purged-at="data.purgedAt"
          :empty="noOutput"
        />

        <template v-else-if="tab === 'decision'">
          <p v-if="!data.decision" class="text-body-medium">{{ t('runs.inspector.noDecision') }}</p>
          <template v-else>
            <table class="w-full text-left text-body-small">
              <caption class="sr-only">
                {{
                  t('runs.inspector.rules')
                }}
              </caption>
              <thead>
                <tr class="border-b border-outline-variant">
                  <th scope="col" class="py-1.5 pr-2">{{ t('runs.inspector.rule') }}</th>
                  <th scope="col" class="py-1.5 pr-2">{{ t('runs.inspector.expected') }}</th>
                  <th scope="col" class="py-1.5 pr-2">{{ t('runs.inspector.actual') }}</th>
                  <th scope="col" class="py-1.5">{{ t('runs.inspector.result') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(rule, i) in data.decision.rules"
                  :key="i"
                  class="border-b border-outline-variant align-top"
                >
                  <td class="py-1.5 pr-2">
                    <code>{{ rule.key }}</code> {{ operator(rule.operator) }}
                  </td>
                  <td class="py-1.5 pr-2 break-all">{{ show(rule.value) }}</td>
                  <td class="py-1.5 pr-2 break-all">
                    {{
                      rule.actual === undefined ? t('runs.inspector.missing') : show(rule.actual)
                    }}
                  </td>
                  <td class="py-1.5">
                    {{
                      rule.error
                        ? t(`runs.inspector.ruleError.${rule.error}`)
                        : rule.matched
                          ? t('runs.inspector.matched')
                          : t('runs.inspector.notMatched')
                    }}
                  </td>
                </tr>
              </tbody>
            </table>
            <p class="mt-2 text-body-medium">
              {{
                data.decision.branch
                  ? t(`runs.inspector.branch.${data.decision.join}`, {
                      branch: t(`builder.branch.${data.decision.branch}`),
                    })
                  : t('runs.inspector.noBranch')
              }}
            </p>
          </template>
        </template>

        <template v-else-if="tab === 'error'">
          <p v-if="!data.error" class="text-body-medium">
            {{
              data.status === 'canceled' || data.status === 'skipped'
                ? t(`runs.inspector.notRun.${data.status}`)
                : t('runs.inspector.noError')
            }}
          </p>
          <div v-else class="rounded-small bg-error-container px-3 py-2 text-on-error-container">
            <p class="text-label-large">
              <code>{{ data.error.code }}</code>
            </p>
            <p class="text-body-medium">{{ data.error.message }}</p>
            <p class="text-body-small">
              {{
                data.error.retryable ? t('runs.inspector.retryable') : t('runs.inspector.permanent')
              }}
            </p>
          </div>
          <p v-if="data.deadLettered" class="mt-2 text-body-medium">
            {{ t('runs.inspector.deadLettered', { n: data.tries.length }) }}
          </p>
          <table v-if="data.tries.length" class="mt-2 w-full text-left text-body-small">
            <caption class="sr-only">
              {{
                t('runs.inspector.tries')
              }}
            </caption>
            <thead>
              <tr class="border-b border-outline-variant">
                <th scope="col" class="py-1.5 pr-2">{{ t('runs.inspector.try') }}</th>
                <th scope="col" class="py-1.5 pr-2">{{ t('runs.inspector.started') }}</th>
                <th scope="col" class="py-1.5 pr-2">{{ t('runs.inspector.took') }}</th>
                <th scope="col" class="py-1.5 pr-2">{{ t('runs.inspector.errorCode') }}</th>
                <th scope="col" class="py-1.5">{{ t('runs.inspector.nextTry') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="one in data.tries"
                :key="one.number"
                class="border-b border-outline-variant"
              >
                <td class="py-1.5 pr-2">{{ one.number }}</td>
                <td class="py-1.5 pr-2">{{ formatTime(one.startedAt, locale) }}</td>
                <td class="py-1.5 pr-2">{{ formatDuration(one.durationMs, locale) }}</td>
                <td class="py-1.5 pr-2">{{ one.errorCode ?? '—' }}</td>
                <td class="py-1.5">
                  {{
                    one.delayMs === null
                      ? '—'
                      : t('runs.inspector.after', { delay: formatDuration(one.delayMs, locale) })
                  }}
                </td>
              </tr>
            </tbody>
          </table>
        </template>

        <template v-else-if="tab === 'logs'">
          <pre
            v-if="data.logs?.length"
            class="max-h-96 overflow-auto rounded-small border border-outline-variant bg-surface px-3 py-2 text-body-small break-words whitespace-pre-wrap"
            >{{ data.logs.join('\n') }}</pre>
          <p v-else-if="data.purgedAt" class="text-body-medium">
            {{ t('runs.inspector.logsPurged') }}
          </p>
          <p v-else class="text-body-medium">{{ t('runs.inspector.noLogs') }}</p>
        </template>
      </div>
    </template>
  </aside>
</template>
