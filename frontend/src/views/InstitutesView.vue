<script setup lang="ts">
import { t } from '../i18n';
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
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
  <section class="page">
    <div class="page-head">
      <div>
        <h1>{{ t('Institutes') }}</h1>
        <p class="muted">{{ t('Industrial Training Institutes') }}</p>
      </div>
      <RouterLink v-if="canManage" :to="{ name: 'institute-new' }" class="btn btn-primary">
        {{ t('Add institute') }}
      </RouterLink>
    </div>

    <div v-if="successMessage" class="alert alert-success" role="status">{{ successMessage }}</div>
    <FormAlert :error="error" />

    <div class="card">
      <div v-if="loading && institutes.length === 0" class="muted">{{ t('Loading institutes…') }}</div>
      <div v-else-if="institutes.length === 0" class="empty-state">
        <p>{{ t('No institutes yet.') }}</p>
        <RouterLink v-if="canManage" :to="{ name: 'institute-new' }" class="btn btn-primary">
          {{ t('Add the first institute') }}
        </RouterLink>
      </div>

      <div v-else class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>{{ t('Institute') }}</th>
              <th>{{ t('MIS code') }}</th>
              <th>{{ t('Ownership') }}</th>
              <th>{{ t('Location') }}</th>
              <th>{{ t('Status') }}</th>
              <th>{{ t('Affiliation valid until') }}</th>
              <th v-if="canManage">{{ t('Actions') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="inst in institutes" :key="inst.id">
              <td>
                <strong>{{ inst.official_name }}</strong>
                <div v-if="inst.short_name" class="muted small">{{ inst.short_name }}</div>
              </td>
              <td><code>{{ inst.mis_code }}</code></td>
              <td>{{ inst.ownership === 'GOVT' ? t('Government') : t('Private') }}</td>
              <td>
                {{ inst.village_city }}
                <div class="muted small">{{ districtName(inst.district_id) }}, {{ stateName(inst.state_id) }}</div>
              </td>
              <td>
                <span class="badge" :class="inst.status === 'ACTIVE' ? 'badge-active' : 'badge-inactive'">
                  {{ t(inst.status) }}
                </span>
              </td>
              <td>{{ inst.affiliation_valid_until ?? '—' }}</td>
              <td v-if="canManage">
                <RouterLink :to="{ name: 'institute-edit', params: { id: inst.id } }" class="btn btn-secondary btn-small">
                  {{ t('Edit') }}
                </RouterLink>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</template>
