<script setup lang="ts">
import type { ConnectionStatus } from '@area/contracts';
import { AreaButton } from '@area/ui';
import { useI18n } from 'vue-i18n';

/**
 * The action of an OAuth2 service row (#190): Connect and Reconnect leave the
 * app for the provider's consent page; Disconnect asks the page to confirm.
 * Some services also let the user choose what AREA can reach, on their own page.
 */
const {
  service,
  label,
  status,
  installUrl = undefined,
} = defineProps<{
  /** Service id, checked by the about.json contract (`^[a-z][a-z0-9-]*$`). */
  service: string;
  /** Display name, for the accessible name of the action. */
  label: string;
  status: ConnectionStatus;
  /** The provider's page to choose what AREA can reach, when it has one. */
  installUrl?: string;
}>();
const emit = defineEmits<{ disconnect: [] }>();

const { t } = useI18n();
const authorizeUrl = `/api/connections/${encodeURIComponent(service)}/authorize`;
</script>

<template>
  <div v-if="status === 'connected'" class="flex flex-wrap items-center gap-2">
    <a
      v-if="installUrl"
      :href="installUrl"
      :aria-label="t('connections.chooseAccessNamed', { name: label })"
      class="state-layer inline-flex h-10 items-center rounded-full bg-secondary-container px-5 text-label-large whitespace-nowrap text-on-secondary-container"
    >
      {{ t('connections.chooseAccess') }}
    </a>
    <AreaButton
      variant="outlined"
      :aria-label="t('connections.disconnectNamed', { name: label })"
      @click="emit('disconnect')"
    >
      {{ t('connections.disconnect') }}
    </AreaButton>
  </div>
  <a
    v-else
    :href="authorizeUrl"
    :aria-label="
      t(status === 'revoked' ? 'connections.reconnectNamed' : 'connections.connectNamed', {
        name: label,
      })
    "
    class="state-layer inline-flex h-10 items-center rounded-full bg-primary px-5 text-label-large whitespace-nowrap text-on-primary"
  >
    {{ t(status === 'revoked' ? 'connections.reconnect' : 'connections.connect') }}
  </a>
</template>
