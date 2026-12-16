import type { Pinia } from 'pinia';
import { createRouter, createWebHistory, type RouterHistory } from 'vue-router';
import { useSessionStore } from '../stores/session';
import { safeRedirect } from './redirect';

declare module 'vue-router' {
  interface RouteMeta {
    /** i18n key of the page title (top bar and document title). */
    titleKey?: string;
    /** Only for signed-in users: others are sent to the login page. */
    requiresAuth?: boolean;
    /** Only for signed-out users: others go to their redirect target. */
    guestOnly?: boolean;
  }
}

const ComingSoonPage = () => import('../pages/ComingSoonPage.vue');

export function setupRouter(
  pinia: Pinia,
  history: RouterHistory = createWebHistory(import.meta.env.BASE_URL),
) {
  const router = createRouter({
    history,
    routes: [
      {
        path: '/login',
        name: 'login',
        component: () => import('../pages/auth/LoginPage.vue'),
        meta: { titleKey: 'auth.login.title', guestOnly: true },
      },
      {
        path: '/register',
        name: 'register',
        component: () => import('../pages/auth/RegisterPage.vue'),
        meta: { titleKey: 'auth.register.title', guestOnly: true },
      },
      {
        path: '/register/sent',
        name: 'register-sent',
        component: () => import('../pages/auth/RegisterSentPage.vue'),
        meta: { titleKey: 'auth.sent.title', guestOnly: true },
      },
      {
        // Not guest-only: a signed-in user may still open a link for another account.
        path: '/confirm',
        name: 'confirm',
        component: () => import('../pages/auth/ConfirmPage.vue'),
        meta: { titleKey: 'auth.confirm.title' },
      },
      // The Builder takes the whole window: outside the app shell.
      {
        path: '/workflows/new',
        name: 'workflow-new',
        component: () => import('../pages/BuilderPage.vue'),
        meta: { titleKey: 'workflows.new', requiresAuth: true },
      },
      {
        path: '/workflows/:id/runs',
        name: 'workflow-runs',
        component: () => import('../pages/RunsPage.vue'),
        meta: { titleKey: 'runs.title', requiresAuth: true },
      },
      {
        path: '/workflows/:id',
        name: 'workflow',
        component: () => import('../pages/BuilderPage.vue'),
        meta: { titleKey: 'builder.title', requiresAuth: true },
      },
      {
        path: '/',
        component: () => import('../layouts/AppShell.vue'),
        meta: { requiresAuth: true },
        children: [
          { path: '', redirect: { name: 'workflows' } },
          {
            path: 'workflows',
            name: 'workflows',
            component: () => import('../pages/WorkflowsPage.vue'),
            meta: { titleKey: 'nav.workflows' },
          },
          {
            path: 'services',
            name: 'services',
            component: () => import('../pages/ServicesPage.vue'),
            meta: { titleKey: 'nav.services' },
          },
          // Where core's OAuth2 callback sends the user back (?service=&result=).
          { path: 'connections', redirect: (to) => ({ name: 'services', query: to.query }) },
          { path: 'runs', name: 'runs', component: ComingSoonPage, meta: { titleKey: 'nav.runs' } },
          {
            path: 'settings',
            name: 'settings',
            component: ComingSoonPage,
            meta: { titleKey: 'nav.settings' },
          },
        ],
      },
      {
        path: '/:pathMatch(.*)*',
        name: 'not-found',
        component: () => import('../pages/NotFoundPage.vue'),
        meta: { titleKey: 'notFound.title' },
      },
    ],
  });

  router.beforeEach(async (to) => {
    const needsUser = to.matched.some((record) => record.meta.requiresAuth);
    if (!needsUser && !to.meta.guestOnly) return true;
    const session = useSessionStore(pinia);
    await session.ensureChecked();
    if (needsUser && !session.signedIn) return { name: 'login', query: { redirect: to.fullPath } };
    if (to.meta.guestOnly && session.signedIn) return safeRedirect(to.query.redirect);
    return true;
  });

  return router;
}
