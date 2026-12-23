import { createApp } from 'vue';
import { createPinia } from 'pinia';
import PrimeVue from 'primevue/config';
import App from './App.vue';
import { primeVueOptions } from './primevue';
import { router } from './router';
import { setUnauthorizedHandler } from './api/client';
import { useAuthStore } from './stores/auth';
import { t } from './i18n';
import 'primeflex/primeflex.css';
import './app.css';

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);
app.use(PrimeVue, primeVueOptions);

// Any request that gets a 401 clears the session and returns to the login page.
setUnauthorizedHandler(() => {
  const auth = useAuthStore(pinia);
  auth.clearSession();
  const current = router.currentRoute.value;
  if (current.name && current.name !== 'login' && current.name !== 'accept-invitation') {
    void router.push({ name: 'login', query: { expired: '1' } });
  }
});

app.use(router);
app.mount('#app');
