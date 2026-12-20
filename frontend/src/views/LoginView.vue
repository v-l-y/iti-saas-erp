<script setup lang="ts">
import { safeRedirect } from '../auth/redirect';
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import FormAlert from '../components/FormAlert.vue';
import LanguageToggle from '../components/LanguageToggle.vue';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const loginId = ref('');
const password = ref('');
const busy = ref(false);
const error = ref<unknown>(null);

const sessionExpired = computed(() => route.query.expired === '1');

const redirectTarget = computed(() => safeRedirect(route.query.redirect));

async function onSubmit(): Promise<void> {
  error.value = null;
  if (!loginId.value.trim() || !password.value) {
    error.value = new Error('Enter your email or mobile number and your password.');
    return;
  }
  busy.value = true;
  try {
    await auth.login(loginId.value.trim(), password.value);
    await router.replace(redirectTarget.value);
  } catch (err) {
    error.value = err;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="auth-page">
    <div class="auth-card card">
      <div class="auth-brand">
        <span class="brand-mark" aria-hidden="true">ITI</span>
        <div>
          <h1>Sign in</h1>
          <p class="muted">ITI SaaS ERP · साइन इन करें</p>
        </div>
      </div>

      <div class="auth-lang"><LanguageToggle /></div>

      <div v-if="sessionExpired" class="alert alert-warning" role="status">
        <p class="alert-message">Your session has expired. Please sign in again.</p>
      </div>

      <FormAlert :error="error" />

      <form class="form-stack" novalidate @submit.prevent="onSubmit">
        <div class="field">
          <label for="login-id">Email or mobile</label>
          <input
            id="login-id"
            v-model="loginId"
            name="login"
            type="text"
            autocomplete="username"
            placeholder="you@example.in or 9876543210"
            required
          />
          <p class="hint">Use your email or 10-digit mobile number · ईमेल या 10 अंकों का मोबाइल नंबर</p>
        </div>

        <div class="field">
          <label for="login-password">Password</label>
          <input
            id="login-password"
            v-model="password"
            name="password"
            type="password"
            autocomplete="current-password"
            required
          />
        </div>

        <button type="submit" class="btn btn-primary btn-block" :disabled="busy">
          {{ busy ? 'Signing in…' : 'Sign in' }}
        </button>
      </form>

      <p class="auth-help">
        Received a staff invitation? Open the invitation link from your email or SMS to set your
        password.
      </p>
    </div>
  </div>
</template>
