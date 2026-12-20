<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { api } from '../api';
import FormAlert from '../components/FormAlert.vue';

const route = useRoute();
const router = useRouter();

// Read the token once, keep it in memory only, and remove it from the address bar so it is not
// left in browser history or sent onward (index.html also sets referrer to no-referrer).
const token = ref(typeof route.query.token === 'string' ? route.query.token : '');
onMounted(() => {
  if (route.query.token !== undefined) {
    const { token: _removed, ...rest } = route.query;
    void router.replace({ query: rest });
  }
});

const name = ref('');
const password = ref('');
const busy = ref(false);
const error = ref<unknown>(null);
const accepted = ref(false);

async function onSubmit(): Promise<void> {
  error.value = null;
  if (!token.value) {
    error.value = new Error('This invitation link is missing its token. Open the link from your invitation message.');
    return;
  }
  if (name.value.trim().length < 2 || !password.value) {
    error.value = new Error('Enter your full name and a password.');
    return;
  }
  busy.value = true;
  try {
    await api.acceptInvitation({
      token: token.value,
      name: name.value.trim(),
      password: password.value,
    });
    accepted.value = true;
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
          <h1>Accept invitation</h1>
          <p class="muted">निमंत्रण स्वीकार करें</p>
        </div>
      </div>

      <div v-if="accepted" class="alert alert-success" role="status" data-testid="invitation-accepted">
        <p class="alert-message">
          Invitation accepted. Your account is ready — please sign in with your email or mobile
          number and the password you set.
        </p>
        <RouterLink :to="{ name: 'login' }" class="btn btn-primary">Go to sign in</RouterLink>
      </div>

      <template v-else>
        <div v-if="!token" class="alert alert-warning" role="status">
          <p class="alert-message">
            This page needs an invitation link. Please open the link from your invitation email or
            SMS.
          </p>
        </div>

        <FormAlert :error="error" />

        <form v-if="token" class="form-stack" novalidate @submit.prevent="onSubmit">
          <div class="field">
            <label for="invite-name">Full name</label>
            <input
              id="invite-name"
              v-model="name"
              name="name"
              type="text"
              autocomplete="name"
              required
            />
          </div>

          <div class="field">
            <label for="invite-password">Password</label>
            <input
              id="invite-password"
              v-model="password"
              name="password"
              type="password"
              autocomplete="new-password"
              required
            />
            <p class="hint">
              At least 10 characters with a letter and a digit. If you already have an account,
              enter its current password. · कम से कम 10 अक्षर, एक अक्षर और एक अंक
            </p>
          </div>

          <button type="submit" class="btn btn-primary btn-block" :disabled="busy">
            {{ busy ? 'Accepting…' : 'Accept invitation' }}
          </button>
        </form>

        <p class="auth-help">
          Already accepted? <RouterLink :to="{ name: 'login' }">Sign in</RouterLink>
        </p>
      </template>
    </div>
  </div>
</template>
