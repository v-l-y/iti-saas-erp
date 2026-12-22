<script setup lang="ts">
import { t } from '../i18n';
import { computed, onMounted, ref, watch } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import { api } from '../api';
import type { Shift, ShiftBody } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();

const shifts = ref<Shift[]>([]);
const loading = ref(false);
const error = ref<unknown>(null);
const success = ref('');

const code = ref('');
const name = ref('');
const startTime = ref('');
const endTime = ref('');
const formError = ref<unknown>(null);
const saving = ref(false);

const instituteId = computed(() => auth.activeInstituteId);
const canView = computed(
  () => instituteId.value !== null && auth.canInInstitute('setup.view', instituteId.value),
);
const canManage = computed(
  () => instituteId.value !== null && auth.canInInstitute('setup.manage', instituteId.value),
);

function formatTime(value: string): string {
  return value ? value.slice(0, 5) : '—';
}

async function load(): Promise<void> {
  error.value = null;
  if (!auth.activeOrgId || instituteId.value === null || !canView.value) {
    shifts.value = [];
    return;
  }
  loading.value = true;
  try {
    const result = await api.listShifts(auth.activeOrgId, instituteId.value);
    shifts.value = result.shifts;
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

function resetForm(): void {
  code.value = '';
  name.value = '';
  startTime.value = '';
  endTime.value = '';
  formError.value = null;
}

async function addShift(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  formError.value = null;
  if (!code.value.trim() || !name.value.trim() || !startTime.value || !endTime.value) {
    formError.value = new Error(t('Enter shift code, name, start time and end time.'));
    return;
  }
  saving.value = true;
  try {
    const body: ShiftBody = {
      code: code.value.trim(),
      name: name.value.trim(),
      start_time: startTime.value,
      end_time: endTime.value,
    };
    await api.createShift(auth.activeOrgId, instituteId.value, body);
    resetForm();
    success.value = t('Shift added.');
    await load();
  } catch (err) {
    formError.value = err;
  } finally {
    saving.value = false;
  }
}

onMounted(() => {
  void load();
});

watch(
  () => [auth.activeOrgId, auth.activeInstituteId],
  () => {
    success.value = '';
    resetForm();
    void load();
  },
);
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('Shifts') }}</h1>
        <p class="m-0 mt-1">
          {{ auth.activeInstitute?.official_name ?? t('No institute selected') }}
        </p>
      </div>
    </div>

    <Card v-if="instituteId === null">
      <template #content>
        <div class="flex flex-column gap-3 align-items-start">
          <p class="m-0">{{ t('Select an institute in the header to manage shifts.') }}</p>
          <Button
            v-if="auth.canOrg('institute.manage')"
            as="router-link"
            :to="{ name: 'institute-new' }"
            :label="t('Add institute')"
          />
        </div>
      </template>
    </Card>

    <Card v-else-if="!canView">
      <template #content>
        <p class="m-0">{{ t('You do not have permission to view shifts for this institute.') }}</p>
      </template>
    </Card>

    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
      <FormAlert :error="error" />

      <Card v-if="canManage">
        <template #title>{{ t('Add shift') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <FormAlert :error="formError" />
            <form class="grid formgrid" novalidate @submit.prevent="addShift">
              <div class="field col-12 md:col-6">
                <label for="shift-code">{{ t('Shift code *') }}</label>
                <InputText id="shift-code" v-model="code" type="text" required maxlength="20" placeholder="S1" fluid />
                <small>{{ t('Example: S1, S2') }}</small>
              </div>
              <div class="field col-12 md:col-6">
                <label for="shift-name">{{ t('Shift name *') }}</label>
                <InputText id="shift-name" v-model="name" type="text" required maxlength="60" :placeholder="t('Shift 1')" fluid />
              </div>
              <div class="field col-12 md:col-6">
                <label for="shift-start">{{ t('Start time *') }}</label>
                <InputText id="shift-start" v-model="startTime" type="time" required fluid />
              </div>
              <div class="field col-12 md:col-6">
                <label for="shift-end">{{ t('End time *') }}</label>
                <InputText id="shift-end" v-model="endTime" type="time" required fluid />
                <small>{{ t('End time must be after start time.') }}</small>
              </div>
              <div class="col-12 flex flex-wrap gap-2">
                <Button type="submit" :label="saving ? t('Adding…') : t('Add shift')" :disabled="saving" />
              </div>
            </form>
          </div>
        </template>
      </Card>

      <Card>
        <template #title>{{ t('Institute shifts') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <p v-if="loading && shifts.length === 0" class="m-0">{{ t('Loading shifts…') }}</p>
            <p v-else-if="shifts.length === 0" class="m-0">{{ t('No shifts added yet.') }}</p>
            <DataTable v-else :value="shifts">
              <Column :header="t('Code')">
                <template #body="{ data }"><code>{{ data.code }}</code></template>
              </Column>
              <Column :header="t('Name')">
                <template #body="{ data }">{{ data.name }}</template>
              </Column>
              <Column :header="t('Start time')">
                <template #body="{ data }">{{ formatTime(data.start_time) }}</template>
              </Column>
              <Column :header="t('End time')">
                <template #body="{ data }">{{ formatTime(data.end_time) }}</template>
              </Column>
            </DataTable>
          </div>
        </template>
      </Card>
    </template>
  </section>
</template>
