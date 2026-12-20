import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import { router } from './router';
import { setUnauthorizedHandler } from './api/client';
import { useAuthStore } from './stores/auth';
import { t } from './i18n';
import './styles.css';

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);

// Any request that gets a 401 clears the session and returns to the login page.
setUnauthorizedHandler(() => {
  const auth = useAuthStore(pinia);
  auth.clearSession();
  const current = router.currentRoute.value;
  if (current.name && current.name !== 'login' && current.name !== 'accept-invitation') {
    void router.push({ name: 'login', query: { expired: '1' } });
  }
});

app.config.globalProperties.t = t;
app.use(router);
app.mount('#app');
