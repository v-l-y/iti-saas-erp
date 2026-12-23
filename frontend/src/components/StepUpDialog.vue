<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import InputText from 'primevue/inputtext';
import { api } from '../api';
import { setStepUpHandler } from '../api/client';
import { t } from '../i18n';
import { useAuthStore } from '../stores/auth';
import FormAlert from './FormAlert.vue';

/** Asks for the password again when the API refuses a sensitive action (approve, pay out, change roles). */
const auth = useAuthStore();
const visible = ref(false);
const password = ref('');
const code = ref('');
const busy = ref(false);
const error = ref<unknown>(null);
let answer: ((confirmed: boolean) => void) | null = null;

setStepUpHandler(() => {
  password.value = '';
  code.value = '';
  error.value = null;
  visible.value = true;
  return new Promise((resolve) => { answer = resolve; });
});

function finish(confirmed: boolean): void {
  visible.value = false;
  answer?.(confirmed);
  answer = null;
}

async function confirm(): Promise<void> {
  busy.value = true;
  error.value = null;
  try {
    await api.stepUp({ password: password.value, ...(auth.user?.mfaEnabled ? { code: code.value.trim() } : {}) });
    finish(true);
  } catch (err) {
    error.value = err;
  } finally {
    password.value = '';
    code.value = '';
    busy.value = false;
  }
}

onBeforeUnmount(() => {
  setStepUpHandler(null);
  finish(false);
});
</script>

<template>
  <Dialog :visible="visible" modal :header="t('Enter your password again')" class="w-full max-w-26rem" @update:visible="finish(false)">
    <form class="flex flex-column gap-3" novalidate data-testid="step-up" @submit.prevent="confirm">
      <p class="m-0">{{ t('This action is sensitive, so please confirm that it is you.') }}</p>
      <FormAlert :error="error" />
      <div class="field m-0">
        <label for="step-up-password">{{ t('Password') }}</label>
        <InputText id="step-up-password" v-model="password" type="password" autocomplete="current-password" autofocus fluid />
      </div>
      <div v-if="auth.user?.mfaEnabled" class="field m-0">
        <label for="step-up-code">{{ t('Code of your authenticator app') }}</label>
        <InputText id="step-up-code" v-model="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" fluid />
      </div>
      <div class="flex justify-content-end gap-2">
        <Button type="button" severity="secondary" :label="t('Cancel')" @click="finish(false)" />
        <Button type="submit" :label="t('Confirm')" :disabled="busy || !password || (auth.user?.mfaEnabled && code.trim().length !== 6)" />
      </div>
    </form>
  </Dialog>
</template>
