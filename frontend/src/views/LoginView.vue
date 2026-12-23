<script setup lang="ts">
import { t } from '../i18n';
import { safeRedirect } from '../auth/redirect';
import { computed, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import Button from 'primevue/button';
import Card from 'primevue/card';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Tag from 'primevue/tag';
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
    error.value = new Error(t('Enter your email or mobile number and your password.'));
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
  <div class="flex align-items-center justify-content-center min-h-screen p-3">
    <Card class="w-full max-w-28rem">
      <template #content>
        <div class="flex flex-column gap-3">
          <div class="flex align-items-center gap-3">
            <Tag value="ITI" />
            <div>
              <h1 class="m-0">{{ t('Sign in') }}</h1>
              <p class="m-0 text-sm">{{ t('ITI SaaS ERP') }}</p>
            </div>
          </div>

          <div><LanguageToggle /></div>

          <Message v-if="sessionExpired" severity="warn" :closable="false" role="status">
            <span class="font-semibold">{{ t('Your session has expired. Please sign in again.') }}</span>
          </Message>

          <FormAlert :error="error" />

          <form class="flex flex-column gap-3" novalidate @submit.prevent="onSubmit">
            <div class="field m-0">
              <label for="login-id">{{ t('Email or mobile') }}</label>
              <InputText
                id="login-id"
                v-model="loginId"
                name="login"
                type="text"
                autocomplete="username"
                placeholder="you@example.in or 9876543210"
                fluid
              />
              <small>{{ t('Use your email or 10-digit mobile number') }}</small>
            </div>

            <div class="field m-0">
              <label for="login-password">{{ t('Password') }}</label>
              <InputText
                id="login-password"
                v-model="password"
                name="password"
                type="password"
                autocomplete="current-password"
                fluid
              />
            </div>

            <Button type="submit" :label="busy ? t('Signing in…') : t('Sign in')" :disabled="busy" fluid />
          </form>

          <p class="m-0 text-sm"><RouterLink :to="{ name: 'forgot-password' }">{{ t('Forgot password?') }}</RouterLink></p>

          <p class="m-0 text-sm">
            {{ t('Received a staff invitation? Open the invitation link from your email or SMS to set your password.') }}
          </p>
        </div>
      </template>
    </Card>
  </div>
</template>
