<script setup lang="ts">
import { ref } from 'vue';
import { RouterLink } from 'vue-router';
import Button from 'primevue/button';
import Card from 'primevue/card';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Tag from 'primevue/tag';
import { api } from '../api';
import FormAlert from '../components/FormAlert.vue';
import { t } from '../i18n';

const loginId = ref('');
const busy = ref(false);
const sent = ref(false);
const error = ref<unknown>(null);

async function onSubmit(): Promise<void> {
  error.value = null;
  if (loginId.value.trim().length < 3) {
    error.value = new Error(t('Enter your email or mobile number.'));
    return;
  }
  busy.value = true;
  try {
    await api.forgotPassword(loginId.value.trim());
    sent.value = true;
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
            <h1 class="m-0">{{ t('Forgot password') }}</h1>
          </div>

          <Message v-if="sent" severity="success" :closable="false" role="status" data-testid="reset-sent">
            {{ t('If this account exists, a link to set a new password is on its way. If nothing arrives, ask your administrator.') }}
          </Message>

          <template v-else>
            <FormAlert :error="error" />
            <form class="flex flex-column gap-3" novalidate @submit.prevent="onSubmit">
              <div class="field m-0">
                <label for="forgot-login">{{ t('Email or mobile') }}</label>
                <InputText id="forgot-login" v-model="loginId" name="login" type="text" autocomplete="username" fluid />
                <small>{{ t('Use your email or 10-digit mobile number') }}</small>
              </div>
              <Button type="submit" :label="busy ? t('Sending…') : t('Send link')" :disabled="busy" fluid />
            </form>
          </template>

          <p class="m-0 text-sm"><RouterLink :to="{ name: 'login' }">{{ t('Back to sign in') }}</RouterLink></p>
        </div>
      </template>
    </Card>
  </div>
</template>
