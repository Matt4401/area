import { createApp } from 'vue';
import App from './App.vue';
import { setupI18n } from './i18n';
import { setupRouter } from './router';

createApp(App).use(setupRouter()).use(setupI18n()).mount('#app');
