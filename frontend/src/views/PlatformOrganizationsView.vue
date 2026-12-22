<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Tag from 'primevue/tag';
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
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('All organizations') }}</h1>
        <p class="m-0 mt-1">{{ t('Every customer on the platform, with its plan and subscription status.') }}</p>
      </div>
      <Button
        as="router-link"
        :to="{ name: 'platform-organization-new' }"
        data-testid="onboard-org"
        :label="t('New organization')"
      />
    </div>

    <Card v-if="!isPlatform">
      <template #content>
        <p class="m-0">{{ t('Only platform administrators can see this page.') }}</p>
      </template>
    </Card>

    <template v-else>
      <FormAlert :error="error" />
      <Card>
        <template #content>
          <div class="flex flex-column gap-3">
            <p v-if="loading && organizations.length === 0" class="m-0">{{ t('Loading…') }}</p>
            <p v-else-if="organizations.length === 0" class="m-0">{{ t('No organizations yet. Add the first customer.') }}</p>
            <DataTable v-else :value="organizations" data-testid="platform-organizations">
              <Column :header="t('Organization')">
                <template #body="{ data }">
                  <span class="font-semibold">{{ data.display_name }}</span>
                  <div class="text-sm"><code>{{ data.code }}</code></div>
                </template>
              </Column>
              <Column :header="t('Plan')">
                <template #body="{ data }">{{ data.plan_code ?? '—' }}</template>
              </Column>
              <Column :header="t('Subscription')">
                <template #body="{ data }">{{ data.subscription_status ? t(data.subscription_status) : '—' }}</template>
              </Column>
              <Column :header="t('Paid until')">
                <template #body="{ data }">{{ formatDate(data.current_period_end) }}</template>
              </Column>
              <Column :header="t('Status')">
                <template #body="{ data }">
                  <Tag :value="t(data.status)" :severity="data.status === 'ACTIVE' ? 'success' : data.status === 'TRIAL' ? 'info' : 'secondary'" />
                </template>
              </Column>
            </DataTable>
          </div>
        </template>
      </Card>
    </template>
  </section>
</template>
