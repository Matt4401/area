import { VueQueryPlugin } from '@tanstack/vue-query';
import { createPinia } from 'pinia';
import { createApp } from 'vue';
import { createAppQueryClient } from './api/query-client';
import App from './App.vue';
import { setupI18n } from './i18n';
import { setupRouter } from './router';
import './styles/main.css';

const pinia = createPinia();

createApp(App)
  .use(pinia)
  .use(VueQueryPlugin, { queryClient: createAppQueryClient() })
  .use(setupRouter(pinia))
  .use(setupI18n())
  .mount('#app');
