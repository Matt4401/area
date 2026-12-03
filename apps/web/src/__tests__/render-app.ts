import { render } from '@testing-library/vue';
import { createMemoryHistory } from 'vue-router';
import App from '../App.vue';
import { setupI18n, type Locale } from '../i18n';
import { setupRouter } from '../router';

export async function renderApp({ path = '/', locale = 'en' as Locale } = {}) {
  const router = setupRouter(createMemoryHistory());
  const i18n = setupI18n(locale);
  await router.push(path);
  await router.isReady();
  return { ...render(App, { global: { plugins: [router, i18n] } }), router, i18n };
}
