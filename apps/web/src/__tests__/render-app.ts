import { VueQueryPlugin } from '@tanstack/vue-query';
import { render } from '@testing-library/vue';
import { createPinia } from 'pinia';
import { vi } from 'vitest';
import { createMemoryHistory } from 'vue-router';
import { createAppQueryClient } from '../api/query-client';
import App from '../App.vue';
import { setupI18n, type Locale } from '../i18n';
import { setupRouter } from '../router';

export const ADA = {
  id: '0b8f6c1e-8d0a-4c1e-9f3a-2f1c7a9d4e11',
  email: 'ada@area.test',
  username: 'ada',
  providers: ['local'],
};

type Reply = Response | ((request: Request) => Response | Promise<Response>);
/** Fake core: `'GET /api/auth/me'` → response. Unknown routes answer 404. */
export type Backend = Record<string, Reply>;

export const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: {
      'content-type': status >= 400 ? 'application/problem+json' : 'application/json',
    },
  });

export const problem = (status: number, code: string) =>
  json(status, { type: 'about:blank', title: 'Error', status, code });

export const signedIn: Backend = { 'GET /api/auth/me': () => json(200, ADA) };
export const signedOut: Backend = { 'GET /api/auth/me': () => problem(401, 'unauthorized') };

export function stubBackend(backend: Backend) {
  const fetch = vi.fn(async (request: Request) => {
    const reply = backend[`${request.method} ${new URL(request.url).pathname}`];
    if (!reply) return problem(404, 'not_found');
    return typeof reply === 'function' ? reply(request) : reply.clone();
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

export async function renderApp({
  path = '/',
  locale = 'en' as Locale,
  backend = signedIn,
  width = 1024,
} = {}) {
  window.innerWidth = width;
  const fetch = stubBackend(backend);
  const pinia = createPinia();
  const router = setupRouter(pinia, createMemoryHistory());
  const i18n = setupI18n(locale);
  await router.push(path);
  await router.isReady();
  const view = render(App, {
    global: {
      plugins: [pinia, router, i18n, [VueQueryPlugin, { queryClient: createAppQueryClient() }]],
    },
  });
  return { ...view, router, i18n, fetch, pinia };
}
