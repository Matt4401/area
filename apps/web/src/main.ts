import { createApp } from 'vue';
import App from './App.vue';
import { setupRouter } from './router';

createApp(App).use(setupRouter()).mount('#app');
