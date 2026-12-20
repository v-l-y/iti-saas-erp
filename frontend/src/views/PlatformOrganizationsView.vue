<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { api } from '../api';
import type { PlatformOrganization } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import { t } from '../i18n';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();

const organizations = ref<PlatformOrganization[]>([]);
const loading = ref(false);
const error = ref<unknown>(null);

const isPlatform = computed(() => auth.user?.userType === 'PLATFORM');

function formatDate(value: string | null): string {
  if (!value) return '—';
  return value.slice(0, 10);
}

async function load(): Promise<void> {
  if (!isPlatform.value) return;
  error.value = null;
  loading.value = true;
  try {
    const result = await api.listPlatformOrganizations();
    organizations.value = result.organizations;
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

onMounted(() => void load());
</script>

<template>
  <section class="page">
    <div class="page-head">
      <div>
        <h1>{{ t('All organizations') }}</h1>
        <p class="muted">{{ t('Every customer on the platform, with its plan and subscription status.') }}</p>
      </div>
      <RouterLink :to="{ name: 'platform-organization-new' }" class="btn btn-primary" data-testid="onboard-org">
        {{ t('New organization') }}
      </RouterLink>
    </div>

    <div v-if="!isPlatform" class="card">
      <p>{{ t('Only platform administrators can see this page.') }}</p>
    </div>

    <template v-else>
      <FormAlert :error="error" />
      <div class="card">
        <p v-if="loading && organizations.length === 0" class="muted">{{ t('Loading…') }}</p>
        <p v-else-if="organizations.length === 0" class="muted">{{ t('No organizations yet. Add the first customer.') }}</p>
        <div v-else class="table-wrap">
          <table class="data-table" data-testid="platform-organizations">
            <thead>
              <tr>
                <th>{{ t('Organization') }}</th>
                <th>{{ t('Plan') }}</th>
                <th>{{ t('Subscription') }}</th>
                <th>{{ t('Paid until') }}</th>
                <th>{{ t('Status') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="org in organizations" :key="org.id">
                <td>
                  <strong>{{ org.display_name }}</strong>
                  <div class="muted small"><code>{{ org.code }}</code></div>
                </td>
                <td>{{ org.plan_code ?? '—' }}</td>
                <td>{{ org.subscription_status ? t(org.subscription_status) : '—' }}</td>
                <td>{{ formatDate(org.current_period_end) }}</td>
                <td>{{ t(org.status) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </section>
</template>
