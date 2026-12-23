<script setup lang="ts">
import { computed, ref } from 'vue';
import qrcode from 'qrcode-generator';
import Button from 'primevue/button';
import Card from 'primevue/card';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Tag from 'primevue/tag';
import { api } from '../api';
import FormAlert from '../components/FormAlert.vue';
import { t } from '../i18n';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const enabled = computed(() => auth.user?.mfaEnabled ?? false);

const password = ref('');
const code = ref('');
const busy = ref(false);
const error = ref<unknown>(null);
const success = ref('');
/** Step 2 of turning it on: the secret waits for the first code of the app. */
const setup = ref<{ secret: string; uri: string } | null>(null);

/** The QR code as one SVG path; drawn here, so the secret goes to no other service. */
const qr = computed(() => {
  if (!setup.value) return null;
  const image = qrcode(0, 'M');
  image.addData(setup.value.uri);
  image.make();
  const size = image.getModuleCount();
  let path = '';
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) if (image.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
  }
  return { size, path };
});

const secretInGroups = computed(() => setup.value?.secret.match(/.{1,4}/g)?.join(' ') ?? '');

async function run(action: () => Promise<void>): Promise<void> {
  busy.value = true;
  error.value = null;
  success.value = '';
  try {
    await action();
  } catch (err) {
    error.value = err;
  } finally {
    code.value = '';
    busy.value = false;
  }
}

const start = () => run(async () => {
  setup.value = await api.setupMfa(password.value);
  password.value = '';
});

const enable = () => run(async () => {
  await api.enableMfa(code.value.trim());
  setup.value = null;
  auth.setMfaEnabled(true);
  success.value = t('Two-step sign-in is on. From now on you need your phone to sign in.');
});

const disable = () => run(async () => {
  await api.disableMfa({ password: password.value, code: code.value.trim() });
  password.value = '';
  auth.setMfaEnabled(false);
  success.value = t('Two-step sign-in is off.');
});
</script>

<template>
  <section class="flex flex-column gap-3">
    <div>
      <h1 class="m-0">{{ t('My account') }}</h1>
      <p class="m-0 mt-1">{{ auth.user?.name }}</p>
    </div>
    <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>

    <Card>
      <template #title>
        <span class="flex align-items-center gap-2">{{ t('Two-step sign-in') }} <Tag :value="enabled ? t('On') : t('Off')" :severity="enabled ? 'success' : 'warn'" data-testid="mfa-status" /></span>
      </template>
      <template #content>
        <div class="flex flex-column gap-3 max-w-30rem">
          <p class="m-0">{{ t('Besides the password, sign-in asks for a 6-digit code that changes every 30 seconds in an app on your phone (Google Authenticator, Microsoft Authenticator or a similar one). A stolen password alone is then of no use.') }}</p>
          <FormAlert :error="error" />

          <form v-if="enabled" class="flex flex-column gap-3" novalidate @submit.prevent="disable">
            <div class="field m-0">
              <label for="mfa-password">{{ t('Password') }}</label>
              <InputText id="mfa-password" v-model="password" type="password" autocomplete="current-password" fluid />
            </div>
            <div class="field m-0">
              <label for="mfa-code">{{ t('Code of your authenticator app') }}</label>
              <InputText id="mfa-code" v-model="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" fluid />
            </div>
            <div><Button type="submit" severity="danger" :label="t('Turn off')" :disabled="busy || !password || code.trim().length !== 6" /></div>
          </form>

          <form v-else-if="!setup" class="flex flex-column gap-3" novalidate @submit.prevent="start">
            <div class="field m-0">
              <label for="mfa-password">{{ t('Password') }}</label>
              <InputText id="mfa-password" v-model="password" type="password" autocomplete="current-password" fluid />
            </div>
            <div><Button type="submit" :label="t('Turn on')" :disabled="busy || !password" /></div>
          </form>

          <form v-else class="flex flex-column gap-3" novalidate @submit.prevent="enable">
            <p class="m-0">{{ t('1. Scan this code with the app, or type the key into it.') }}</p>
            <svg v-if="qr" :viewBox="`-4 -4 ${qr.size + 8} ${qr.size + 8}`" width="220" height="220" role="img" :aria-label="t('QR code for the authenticator app')" data-testid="mfa-qr">
              <rect x="-4" y="-4" :width="qr.size + 8" :height="qr.size + 8" fill="#fff" />
              <path :d="qr.path" fill="#000" shape-rendering="crispEdges" />
            </svg>
            <code data-testid="mfa-secret">{{ secretInGroups }}</code>
            <a :href="setup.uri">{{ t('On this phone: open in the app') }}</a>
            <div class="field m-0">
              <label for="mfa-code">{{ t('2. Enter the code that the app shows') }}</label>
              <InputText id="mfa-code" v-model="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" fluid />
            </div>
            <div class="flex gap-2">
              <Button type="submit" :label="t('Confirm')" :disabled="busy || code.trim().length !== 6" />
              <Button type="button" severity="secondary" :label="t('Cancel')" @click="setup = null" />
            </div>
          </form>
        </div>
      </template>
    </Card>
  </section>
</template>
