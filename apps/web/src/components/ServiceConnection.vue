<script setup lang="ts">
import type { ConnectionStatus } from '@area/contracts';
import { AreaButton } from '@area/ui';
import { useI18n } from 'vue-i18n';

/**
 * The action of an OAuth2 service row (#190): Connect and Reconnect leave the
 * app for the provider's consent page; Disconnect asks the page to confirm.
 */
const { service, label, status } = defineProps<{
  /** Service id, checked by the about.json contract (`^[a-z][a-z0-9-]*$`). */
  service: string;
  /** Display name, for the accessible name of the action. */
  label: string;
  status: ConnectionStatus;
}>();
const emit = defineEmits<{ disconnect: [] }>();

const { t } = useI18n();
const authorizeUrl = `/api/connections/${encodeURIComponent(service)}/authorize`;
</script>

<template>
  <AreaButton
    v-if="status === 'connected'"
    variant="outlined"
    :aria-label="t('connections.disconnectNamed', { name: label })"
    @click="emit('disconnect')"
  >
    {{ t('connections.disconnect') }}
  </AreaButton>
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
