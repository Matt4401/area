import { useQueryClient } from '@tanstack/vue-query';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { api, unwrap } from '../api/client';
import type { components } from '../api/schema';

export type CurrentUser = components['schemas']['CurrentUserDto'];

/**
 * Who is signed in, from `GET /api/auth/me` (ADR-0003: the session is the one
 * piece of server data kept in Pinia, because the router guard reads it).
 */
export const useSessionStore = defineStore('session', () => {
  const user = ref<CurrentUser | null>(null);
  const checked = ref(false);
  const signedIn = computed(() => user.value !== null);

  /** Asks core who the cookie belongs to. Any failure counts as signed out. */
  async function refresh(): Promise<void> {
    try {
      user.value = await unwrap(api.GET('/api/auth/me'));
    } catch {
      user.value = null;
    }
    checked.value = true;
  }

  async function ensureChecked(): Promise<void> {
    if (!checked.value) await refresh();
  }

  async function logout(): Promise<void> {
    // A 401 means the session was already gone: signed out either way.
    await unwrap(api.POST('/api/auth/logout')).catch(() => undefined);
    user.value = null;
  }

  return { user, checked, signedIn, refresh, ensureChecked, logout };
});

/** Signs out and drops every cached query, so the next user sees none of it. */
export function useLogout() {
  const session = useSessionStore();
  const queryClient = useQueryClient();
  return async () => {
    await session.logout();
    queryClient.clear();
  };
}
