<script setup lang="ts">
import { AreaIcon, type IconName } from '@area/ui';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import LanguageSwitcher from '../components/LanguageSwitcher.vue';
import { useMediaQuery, WIDE_WINDOW } from '../composables/useMediaQuery';
import { useLogout } from '../stores/session';

/**
 * Signed-in frame (#211, mock in mocks/app-shell): M3 navigation rail on wide
 * windows, navigation bar below 840px, top app bar with the page title.
 */
const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const wide = useMediaQuery(WIDE_WINDOW);
const logout = useLogout();

const destinations: { name: string; label: string; icon: IconName; activeIcon: IconName }[] = [
  { name: 'workflows', label: 'nav.workflows', icon: 'accountTree', activeIcon: 'accountTreeFill' },
  { name: 'services', label: 'nav.services', icon: 'apps', activeIcon: 'apps' },
  { name: 'runs', label: 'nav.runs', icon: 'history', activeIcon: 'history' },
  { name: 'settings', label: 'nav.settings', icon: 'settings', activeIcon: 'settingsFill' },
];

async function signOut() {
  await logout();
  await router.push({ name: 'login' });
}
</script>

<template>
  <div class="flex min-h-dvh bg-surface text-on-surface">
    <nav
      v-if="wide"
      :aria-label="t('nav.label')"
      class="sticky top-0 flex h-dvh w-24 shrink-0 flex-col items-center gap-4 bg-surface-container py-4"
    >
      <span
        aria-hidden="true"
        class="grid size-10 place-items-center rounded-medium bg-primary-container text-title-medium text-on-primary-container"
      >
        A
      </span>
      <RouterLink
        :to="{ name: 'workflow-new' }"
        :aria-label="t('workflows.new')"
        class="state-layer my-2 grid size-14 place-items-center rounded-large bg-primary-container text-on-primary-container"
      >
        <AreaIcon name="add" />
      </RouterLink>
      <ul class="flex flex-col gap-3">
        <li v-for="item in destinations" :key="item.name">
          <RouterLink v-slot="{ href, navigate, isActive }" :to="{ name: item.name }" custom>
            <a
              :href="href"
              :aria-current="isActive ? 'page' : undefined"
              class="group flex w-20 flex-col items-center gap-1 text-label-medium"
              :class="isActive ? 'text-on-surface' : 'text-on-surface-variant'"
              @click="navigate"
            >
              <span
                class="state-layer grid h-8 w-14 place-items-center rounded-full motion-effects-default transition-colors"
                :class="{ 'bg-secondary-container text-on-secondary-container': isActive }"
              >
                <AreaIcon :name="isActive ? item.activeIcon : item.icon" />
              </span>
              {{ t(item.label) }}
            </a>
          </RouterLink>
        </li>
      </ul>
    </nav>

    <div class="flex min-w-0 flex-1 flex-col">
      <header class="flex h-16 shrink-0 items-center justify-between gap-4 pr-4 pl-6">
        <h1 class="truncate text-title-large">
          {{ route.meta.titleKey ? t(route.meta.titleKey) : '' }}
        </h1>
        <div class="flex items-center gap-2">
          <LanguageSwitcher />
          <button
            type="button"
            :aria-label="t('session.logout')"
            class="state-layer grid size-10 cursor-pointer place-items-center rounded-full text-on-surface-variant"
            @click="signOut"
          >
            <AreaIcon name="logout" />
          </button>
        </div>
      </header>
      <main
        id="main"
        tabindex="-1"
        class="flex-1 px-4 pb-32 outline-none min-[840px]:px-6 min-[840px]:pb-6"
      >
        <RouterView />
        <RouterLink
          v-if="!wide"
          :to="{ name: 'workflow-new' }"
          :aria-label="t('workflows.new')"
          class="state-layer fixed right-4 bottom-24 grid size-14 place-items-center rounded-large bg-primary-container text-on-primary-container shadow-md"
        >
          <AreaIcon name="add" />
        </RouterLink>
      </main>
    </div>

    <template v-if="!wide">
      <nav
        :aria-label="t('nav.label')"
        class="fixed inset-x-0 bottom-0 h-20 bg-surface-container pb-[env(safe-area-inset-bottom)]"
      >
        <ul class="grid h-full grid-cols-4">
          <li v-for="item in destinations" :key="item.name">
            <RouterLink v-slot="{ href, navigate, isActive }" :to="{ name: item.name }" custom>
              <a
                :href="href"
                :aria-current="isActive ? 'page' : undefined"
                class="flex h-full flex-col items-center justify-center gap-1 text-label-medium"
                :class="isActive ? 'text-on-surface' : 'text-on-surface-variant'"
                @click="navigate"
              >
                <span
                  class="state-layer grid h-8 w-16 place-items-center rounded-full motion-effects-default transition-colors"
                  :class="{ 'bg-secondary-container text-on-secondary-container': isActive }"
                >
                  <AreaIcon :name="isActive ? item.activeIcon : item.icon" />
                </span>
                {{ t(item.label) }}
              </a>
            </RouterLink>
          </li>
        </ul>
      </nav>
    </template>
  </div>
</template>
