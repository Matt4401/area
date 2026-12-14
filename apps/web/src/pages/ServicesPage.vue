<script setup lang="ts">
import { connectionResult, type ConnectionResult, type TranslatedText } from '@area/contracts';
import { AreaButton, AreaDialog, AreaIcon } from '@area/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { api, unwrap } from '../api/client';
import ServiceConnection from '../components/ServiceConnection.vue';
import { useLocale } from '../i18n';
import { localize } from '../i18n/translated';

/**
 * Every service from about.json (#171, ENG-EXT): nothing here names a service,
 * so a connector started after the build shows up on the next load.
 */
const { t, locale } = useI18n();

const about = useQuery({
  queryKey: ['about'],
  queryFn: () => unwrap(api.GET('/api/about.json')),
});

// The user's OAuth2 connections (#190), by service name.
const connections = useQuery({
  queryKey: ['connections'],
  queryFn: () => unwrap(api.GET('/api/connections')),
});
const connectionOf = (service: string) =>
  connections.data.value?.connections.find((c) => c.service === service);

const lang = useLocale();
const text = (value: TranslatedText) => localize(value, lang());

const formatDate = (iso: string): string =>
  new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );

const nameOf = (service: string) => {
  const found = about.data.value?.services.find((s) => s.name === service);
  return found ? text(found.displayName).text : service;
};

/** Where the OAuth2 callback sent the user back: `?service=&result=`, shown once. */
const route = useRoute();
const router = useRouter();
const outcome = ref<{ service: string; result: ConnectionResult }>();
{
  const result = connectionResult.safeParse(route.query.result);
  if (result.success && typeof route.query.service === 'string') {
    outcome.value = { service: route.query.service, result: result.data };
    void router.replace({ query: {} });
  }
}
const outcomeText = computed(() =>
  outcome.value
    ? t(`connections.result.${outcome.value.result}`, { name: nameOf(outcome.value.service) })
    : undefined,
);

const queryClient = useQueryClient();
const confirming = ref<string>();
const confirmOpen = computed({
  get: () => confirming.value !== undefined,
  set: (value) => {
    if (!value) confirming.value = undefined;
  },
});
const disconnect = useMutation({
  mutationFn: (service: string) =>
    unwrap(api.DELETE('/api/connections/{service}', { params: { path: { service } } })),
  onSuccess: () => (confirming.value = undefined),
  onSettled: () => queryClient.invalidateQueries({ queryKey: ['connections'] }),
});

const statusLabel = (service: string) => {
  const connection = connectionOf(service);
  if (!connection) return t('services.account');
  return t(`connections.status.${connection.status}`);
};

const open = ref(new Set<string>());
function toggle(name: string) {
  const next = new Set(open.value);
  if (!next.delete(name)) next.add(name);
  open.value = next;
}
</script>

<template>
  <ul
    v-if="about.isPending.value"
    aria-busy="true"
    :aria-label="t('services.loading')"
    class="flex flex-col gap-1 pt-2"
  >
    <li
      v-for="n in 3"
      :key="n"
      class="h-20 rounded-extra-small bg-surface-container first:rounded-t-extra-large last:rounded-b-extra-large"
    />
  </ul>

  <div v-else-if="about.isError.value" role="alert" class="flex flex-col items-start gap-3 pt-2">
    <p class="text-body-large text-error">{{ t('services.loadError') }}</p>
    <AreaButton variant="tonal" @click="about.refetch()">{{ t('common.retry') }}</AreaButton>
  </div>

  <p
    v-else-if="!about.data.value?.services.length"
    class="pt-2 text-body-large text-on-surface-variant"
  >
    {{ t('services.empty') }}
  </p>

  <template v-else>
    <p class="mb-4 text-body-medium text-on-surface-variant">{{ t('services.intro') }}</p>
    <div
      v-if="outcome"
      :role="outcome.result === 'connected' ? 'status' : 'alert'"
      class="mb-4 flex items-center justify-between gap-3 rounded-medium px-4 py-3 text-body-medium"
      :class="
        outcome.result === 'connected'
          ? 'bg-secondary-container text-on-secondary-container'
          : 'bg-error-container text-on-error-container'
      "
    >
      <p>{{ outcomeText }}</p>
      <button
        type="button"
        :aria-label="t('connections.dismiss')"
        class="state-layer grid size-10 shrink-0 place-items-center rounded-full"
        @click="outcome = undefined"
      >
        <AreaIcon name="close" />
      </button>
    </div>
    <div
      v-if="connections.isError.value"
      role="alert"
      class="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-medium bg-error-container px-4 py-3 text-body-medium text-on-error-container"
    >
      <p>{{ t('connections.loadError') }}</p>
      <AreaButton variant="text" @click="connections.refetch()">{{ t('common.retry') }}</AreaButton>
    </div>
    <ul class="flex flex-col gap-1">
      <li
        v-for="service in about.data.value.services"
        :key="service.name"
        class="overflow-hidden rounded-extra-small bg-surface-container-low first:rounded-t-extra-large last:rounded-b-extra-large"
      >
        <div class="flex flex-wrap items-center min-[840px]:flex-nowrap">
          <h2 class="min-w-0 flex-1 basis-full min-[840px]:basis-auto">
            <button
              type="button"
              :aria-expanded="open.has(service.name)"
              :aria-controls="`service-${service.name}`"
              :aria-labelledby="`service-${service.name}-name`"
              :aria-describedby="`service-${service.name}-desc service-${service.name}-meta`"
              class="state-layer flex w-full items-center gap-4 px-4 py-4 text-left min-[840px]:px-5"
              @click="toggle(service.name)"
            >
              <span
                class="grid size-12 shrink-0 place-items-center rounded-large border-l-4 bg-surface-container-highest"
                :class="{ 'opacity-60': !service.available }"
                :style="{ borderLeftColor: service.color }"
              >
                <img v-if="service.iconUrl" :src="service.iconUrl" alt="" class="size-7" />
                <span v-else aria-hidden="true" class="text-title-medium">
                  {{ text(service.displayName).text.charAt(0) }}
                </span>
              </span>
              <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                <span class="flex flex-wrap items-center gap-2">
                  <span
                    :id="`service-${service.name}-name`"
                    :lang="text(service.displayName).lang"
                    class="text-title-medium"
                    :class="service.available ? 'text-on-surface' : 'text-on-surface-variant'"
                  >
                    {{ text(service.displayName).text }}
                  </span>
                  <span
                    v-if="!service.available"
                    class="rounded-small bg-error-container px-2 py-0.5 text-label-small text-on-error-container"
                  >
                    {{ t('services.unavailable') }}
                  </span>
                </span>
                <span
                  :id="`service-${service.name}-desc`"
                  :lang="text(service.description).lang"
                  class="text-body-medium text-on-surface-variant"
                  :class="{ truncate: !open.has(service.name) }"
                >
                  {{ text(service.description).text }}
                </span>
                <span
                  v-if="!service.available"
                  :id="`service-${service.name}-meta`"
                  class="text-body-small text-on-surface-variant"
                >
                  {{ t('services.unavailableSince', { date: formatDate(service.lastSeenAt) }) }}
                </span>
                <span
                  v-else
                  :id="`service-${service.name}-meta`"
                  class="mt-1.5 flex flex-wrap gap-2"
                >
                  <span
                    v-for="label in [
                      t('services.actionCount', service.actions.length),
                      t('services.reactionCount', service.reactions.length),
                      service.auth.type === 'oauth2'
                        ? statusLabel(service.name)
                        : t('services.noAccount'),
                    ]"
                    :key="label"
                    class="rounded-small border border-outline-variant px-2 py-0.5 text-label-medium text-on-surface-variant"
                  >
                    {{ label }}
                  </span>
                  <span
                    v-if="connectionOf(service.name)?.status === 'revoked'"
                    class="w-full text-body-small text-on-surface-variant"
                  >
                    {{ t('connections.revokedNote', { name: text(service.displayName).text }) }}
                  </span>
                  <span
                    v-else-if="connectionOf(service.name)?.connectable === false"
                    class="w-full text-body-small text-on-surface-variant"
                  >
                    {{ t('connections.notConnectable') }}
                  </span>
                </span>
              </span>
              <AreaIcon
                name="keyboardArrowDown"
                class="text-on-surface-variant motion-spatial-fast transition-transform"
                :class="{ 'rotate-180': open.has(service.name) }"
              />
            </button>
          </h2>
          <div
            v-if="connectionOf(service.name)?.connectable"
            class="shrink-0 pb-4 pl-20 min-[840px]:p-0 min-[840px]:pr-5"
          >
            <ServiceConnection
              :service="service.name"
              :label="text(service.displayName).text"
              :status="connectionOf(service.name)!.status"
              @disconnect="confirming = service.name"
            />
          </div>
        </div>
        <div
          v-show="open.has(service.name)"
          :id="`service-${service.name}`"
          class="grid gap-4 px-4 pb-5 min-[840px]:grid-cols-2 min-[840px]:gap-6 min-[840px]:pr-5 min-[840px]:pl-21"
        >
          <section
            v-for="group in [
              { title: t('services.actions'), nodes: service.actions },
              { title: t('services.reactions'), nodes: service.reactions },
            ]"
            :key="group.title"
          >
            <h3 class="mb-2 text-title-small text-on-surface-variant">{{ group.title }}</h3>
            <ul v-if="group.nodes.length" class="flex flex-col gap-2">
              <li
                v-for="node in group.nodes"
                :key="node.id"
                class="rounded-medium bg-surface-container px-3.5 py-2.5"
              >
                <p class="flex flex-wrap items-center gap-2 text-body-large text-on-surface">
                  <span :lang="text(node.label).lang">{{ text(node.label).text }}</span>
                  <span
                    v-if="node.deprecated"
                    class="rounded-extra-small border border-outline px-1.5 text-label-small text-on-surface-variant"
                  >
                    {{ t('services.deprecated') }}
                  </span>
                </p>
                <p
                  :lang="text(node.description).lang"
                  class="text-body-medium text-on-surface-variant"
                >
                  {{ text(node.description).text }}
                </p>
              </li>
            </ul>
            <p v-else class="text-body-medium text-on-surface-variant">{{ t('services.none') }}</p>
          </section>
        </div>
      </li>
    </ul>
    <AreaDialog
      v-model:open="confirmOpen"
      :close-label="t('connections.confirm.cancel')"
      :title="t('connections.confirm.title', { name: nameOf(confirming ?? '') })"
      :description="t('connections.confirm.body', { name: nameOf(confirming ?? '') })"
    >
      <p v-if="disconnect.isError.value" role="alert" class="text-body-medium text-error">
        {{ t('connections.confirm.error') }}
      </p>
      <template #actions="{ close }">
        <AreaButton variant="text" @click="close()">{{
          t('connections.confirm.cancel')
        }}</AreaButton>
        <AreaButton
          variant="text"
          :disabled="disconnect.isPending.value"
          @click="confirming && disconnect.mutate(confirming)"
        >
          {{ t('connections.disconnect') }}
        </AreaButton>
      </template>
    </AreaDialog>
  </template>
</template>
