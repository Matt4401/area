import { render } from '@testing-library/vue';
import { createMemoryHistory } from 'vue-router';
import App from '../App.vue';
import { setupRouter } from '../router';

export async function renderApp({ path = '/' } = {}) {
  const router = setupRouter(createMemoryHistory());
  await router.push(path);
  await router.isReady();
  return { ...render(App, { global: { plugins: [router] } }), router };
}
