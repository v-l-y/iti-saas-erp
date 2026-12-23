<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import Button from 'primevue/button';
import Card from 'primevue/card';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Tag from 'primevue/tag';
import { api } from '../api';
import FormAlert from '../components/FormAlert.vue';
import { t } from '../i18n';

const route = useRoute();
const router = useRouter();

// Like the invitation page: keep the token in memory only and take it out of the address bar.
const token = ref(typeof route.query.token === 'string' ? route.query.token : '');
onMounted(() => {
  if (route.query.token !== undefined) {
    const { token: _removed, ...rest } = route.query;
    void router.replace({ query: rest });
  }
});

const password = ref('');
const repeat = ref('');
const busy = ref(false);
const done = ref(false);
const error = ref<unknown>(null);

async function onSubmit(): Promise<void> {
  error.value = null;
  if (!password.value || password.value !== repeat.value) {
    error.value = new Error(t('Enter the same new password twice.'));
    return;
  }
  busy.value = true;
  try {
    await api.resetPassword(token.value, password.value);
    done.value = true;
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
            <h1 class="m-0">{{ t('Set a new password') }}</h1>
          </div>

          <Message v-if="done" severity="success" :closable="false" role="status" data-testid="reset-done">
            <div class="flex flex-column gap-2 align-items-start">
              <span class="font-semibold">{{ t('Your password is changed. Sign in with the new password.') }}</span>
              <Button as="router-link" :to="{ name: 'login' }" size="small" :label="t('Go to sign in')" />
            </div>
          </Message>

          <Message v-else-if="!token" severity="warn" :closable="false" role="status">
            {{ t('Open this page with the link from your password message.') }}
          </Message>

          <template v-else>
            <FormAlert :error="error" />
            <form class="flex flex-column gap-3" novalidate @submit.prevent="onSubmit">
              <div class="field m-0">
                <label for="reset-password">{{ t('New password') }}</label>
                <InputText id="reset-password" v-model="password" type="password" autocomplete="new-password" fluid />
                <small>{{ t('At least 10 characters with a letter and a digit.') }}</small>
              </div>
              <div class="field m-0">
                <label for="reset-repeat">{{ t('New password again') }}</label>
                <InputText id="reset-repeat" v-model="repeat" type="password" autocomplete="new-password" fluid />
              </div>
              <Button type="submit" :label="busy ? t('Saving…') : t('Save password')" :disabled="busy" fluid />
            </form>
          </template>

          <p v-if="!done" class="m-0 text-sm"><RouterLink :to="{ name: 'forgot-password' }">{{ t('Ask for a new link') }}</RouterLink></p>
        </div>
      </template>
    </Card>
  </div>
</template>
