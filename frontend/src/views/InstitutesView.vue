<script setup lang="ts">
import { t } from '../i18n';
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Message from 'primevue/message';
import Tag from 'primevue/tag';
import { api } from '../api';
import type { District, InstituteSummary, State } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const route = useRoute();

const institutes = ref<InstituteSummary[]>([]);
const states = ref<State[]>([]);
const districts = ref<District[]>([]);
const loading = ref(false);
const error = ref<unknown>(null);

const canManage = computed(() => auth.canOrg('institute.manage'));
const successMessage = computed(() => {
  if (route.query.created === '1') return t('Institute created.');
  if (route.query.saved === '1') return t('Institute saved.');
  return '';
});

function stateName(id: number): string {
  return states.value.find((s) => s.id === id)?.name ?? `#${id}`;
}

function districtName(id: number): string {
  return districts.value.find((d) => d.id === id)?.name ?? `#${id}`;
}

async function load(): Promise<void> {
  error.value = null;
  if (!auth.activeOrgId) return;
  loading.value = true;
  try {
    const [instituteResult, stateResult, districtResult] = await Promise.all([
      api.listInstitutes(auth.activeOrgId),
      api.listStates(),
      api.listDistricts(),
    ]);
    institutes.value = instituteResult.institutes;
    states.value = stateResult.states;
    districts.value = districtResult.districts;
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void load();
});

watch(
  () => auth.activeOrgId,
  () => {
    void load();
  },
);
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('Institutes') }}</h1>
        <p class="m-0 mt-1">{{ t('Industrial Training Institutes') }}</p>
      </div>
      <Button
        v-if="canManage"
        as="router-link"
        :to="{ name: 'institute-new' }"
        :label="t('Add institute')"
      />
    </div>

    <FormAlert :error="error" />
    <Message v-if="successMessage" severity="success" :closable="false" role="status">{{ successMessage }}</Message>

    <Card>
      <template #content>
        <div class="flex flex-column gap-3">
          <p v-if="loading && institutes.length === 0" class="m-0">{{ t('Loading institutes…') }}</p>
          <div v-else-if="institutes.length === 0" class="flex flex-column gap-3 align-items-start">
            <p class="m-0">{{ t('No institutes yet.') }}</p>
            <Button
              v-if="canManage"
              as="router-link"
              :to="{ name: 'institute-new' }"
              :label="t('Add the first institute')"
            />
          </div>

          <DataTable v-else :value="institutes">
            <Column :header="t('Institute')">
              <template #body="{ data }">
                <span class="font-semibold">{{ data.official_name }}</span>
                <div v-if="data.short_name" class="text-sm">{{ data.short_name }}</div>
              </template>
            </Column>
            <Column :header="t('MIS code')">
              <template #body="{ data }"><code>{{ data.mis_code }}</code></template>
            </Column>
            <Column :header="t('Ownership')">
              <template #body="{ data }">{{ data.ownership === 'GOVT' ? t('Government') : t('Private') }}</template>
            </Column>
            <Column :header="t('Location')">
              <template #body="{ data }">
                {{ data.village_city }}
                <div class="text-sm">{{ districtName(data.district_id) }}, {{ stateName(data.state_id) }}</div>
              </template>
            </Column>
            <Column :header="t('Status')">
              <template #body="{ data }">
                <Tag :value="t(data.status)" :severity="data.status === 'ACTIVE' ? 'success' : 'secondary'" />
              </template>
            </Column>
            <Column :header="t('Affiliation valid until')">
              <template #body="{ data }">{{ data.affiliation_valid_until ?? '—' }}</template>
            </Column>
            <Column v-if="canManage" :header="t('Actions')">
              <template #body="{ data }">
                <Button
                  as="router-link"
                  :to="{ name: 'institute-edit', params: { id: data.id } }"
                  size="small"
                  severity="secondary"
                  :label="t('Edit')"
                />
              </template>
            </Column>
          </DataTable>
        </div>
      </template>
    </Card>
  </section>
</template>
