<script setup lang="ts">
import { t } from '../i18n';
import { onMounted, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import Button from 'primevue/button';
import Card from 'primevue/card';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Tag from 'primevue/tag';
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
    error.value = new Error(t('This invitation link is missing its token. Open the link from your invitation message.'));
    return;
  }
  if (name.value.trim().length < 2 || !password.value) {
    error.value = new Error(t('Enter your full name and a password.'));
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
  <div class="flex align-items-center justify-content-center min-h-screen p-3">
    <Card class="w-full max-w-28rem">
      <template #content>
        <div class="flex flex-column gap-3">
          <div class="flex align-items-center gap-3">
            <Tag value="ITI" />
            <h1 class="m-0">{{ t('Accept invitation') }}</h1>
          </div>

          <template v-if="accepted">
            <Message severity="success" :closable="false" role="status" data-testid="invitation-accepted">
              <div class="flex flex-column gap-2 align-items-start">
                <span class="font-semibold">
                  {{ t('Invitation accepted. Your account is ready — please sign in with your email or mobile number and the password you set.') }}
                </span>
                <Button as="router-link" :to="{ name: 'login' }" size="small" :label="t('Go to sign in')" />
              </div>
            </Message>
          </template>

          <template v-else>
            <Message v-if="!token" severity="warn" :closable="false" role="status">
              <span class="font-semibold">
                {{ t('This page needs an invitation link. Please open the link from your invitation email or SMS.') }}
              </span>
            </Message>

            <FormAlert :error="error" />

            <form v-if="token" class="flex flex-column gap-3" novalidate @submit.prevent="onSubmit">
              <div class="field m-0">
                <label for="invite-name">{{ t('Full name') }}</label>
                <InputText
                  id="invite-name"
                  v-model="name"
                  name="name"
                  type="text"
                  autocomplete="name"
                  fluid
                />
              </div>

              <div class="field m-0">
                <label for="invite-password">{{ t('Password') }}</label>
                <InputText
                  id="invite-password"
                  v-model="password"
                  name="password"
                  type="password"
                  autocomplete="new-password"
                  fluid
                />
                <small>
                  {{ t('At least 10 characters with a letter and a digit. If you already have an account, enter its current password.') }}
                </small>
              </div>

              <Button
                type="submit"
                :label="busy ? t('Accepting…') : t('Accept invitation')"
                :disabled="busy"
                fluid
              />
            </form>

            <p class="m-0 text-sm">
              {{ t('Already accepted?') }} <RouterLink :to="{ name: 'login' }">{{ t('Sign in') }}</RouterLink>
            </p>
          </template>
        </div>
      </template>
    </Card>
  </div>
</template>
