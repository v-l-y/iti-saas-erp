<script setup lang="ts">
import { t } from '../i18n';
import { computed, onMounted, ref, watch } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Select from 'primevue/select';
import Tag from 'primevue/tag';
import { api } from '../api';
import type { Batch, Intake, TradeUnit } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();

const batches = ref<Batch[]>([]);
const tradeUnits = ref<TradeUnit[]>([]);
const intakes = ref<Intake[]>([]);
const loading = ref(false);
const error = ref<unknown>(null);
const success = ref('');

const showForm = ref(false);
const formError = ref<unknown>(null);
const saving = ref(false);
const tradeUnitId = ref('');
const intakeId = ref('');
const batchCode = ref('');
const seatCapacity = ref('');

const instituteId = computed(() => auth.activeInstituteId);
const canView = computed(() => instituteId.value !== null && auth.canInInstitute('admission.view', instituteId.value));
const canManage = computed(() => instituteId.value !== null && auth.canInInstitute('admission.manage', instituteId.value));

const tradeUnitOptions = computed(() =>
  tradeUnits.value.map((u) => ({ value: String(u.id), label: `${u.trade_name} — ${t('Unit')} ${u.unit_no}` })),
);
const intakeOptions = computed(() =>
  intakes.value.map((i) => ({ value: String(i.id), label: `${i.session_label} · ${i.training_pattern}` })),
);

function formatDate(value: string | null | undefined): string {
  return value ? value.slice(0, 10) : '—';
}

async function load(): Promise<void> {
  error.value = null;
  if (!auth.activeOrgId || !canView.value || instituteId.value === null) {
    batches.value = [];
    return;
  }
  loading.value = true;
  try {
    const result = await api.listBatches(auth.activeOrgId, instituteId.value);
    batches.value = result.batches;
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

async function loadOptions(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  try {
    const [units, intakeResult] = await Promise.all([
      api.listTradeUnits(auth.activeOrgId, instituteId.value),
      api.listIntakes(),
    ]);
    tradeUnits.value = units.tradeUnits.filter((u) => u.status === 'ACTIVE');
    intakes.value = intakeResult.intakes;
  } catch {
    tradeUnits.value = [];
    intakes.value = [];
  }
}

async function openForm(): Promise<void> {
  showForm.value = !showForm.value;
  formError.value = null;
  if (showForm.value) {
    tradeUnitId.value = '';
    intakeId.value = '';
    batchCode.value = '';
    seatCapacity.value = '';
    await loadOptions();
  }
}

async function create(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  formError.value = null;
  if (!tradeUnitId.value || !intakeId.value) {
    formError.value = new Error(t('Choose a trade unit and an academic intake.'));
    return;
  }
  saving.value = true;
  try {
    const result = await api.createBatch(auth.activeOrgId, instituteId.value, {
      trade_unit_id: Number(tradeUnitId.value),
      academic_intake_id: Number(intakeId.value),
      batch_code: batchCode.value.trim() || undefined,
      seat_capacity: seatCapacity.value.trim() ? Number(seatCapacity.value) : undefined,
    });
    success.value = t('Batch created: {code}', { code: result.batchCode });
    showForm.value = false;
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
    showForm.value = false;
    void load();
  },
);
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('Batches') }}</h1>
        <p class="m-0 mt-1">{{ auth.activeInstitute?.official_name ?? t('No institute selected') }}</p>
      </div>
      <Button v-if="canManage" :label="showForm ? t('Close form') : t('Add batch')" @click="openForm" />
    </div>

    <Card v-if="instituteId === null">
      <template #content>
        <p class="m-0">{{ t('Select an institute in the header to manage batches.') }}</p>
      </template>
    </Card>

    <Card v-else-if="!canView">
      <template #content>
        <p class="m-0">{{ t('You do not have permission to view batches for this institute.') }}</p>
      </template>
    </Card>

    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
      <FormAlert :error="error" />

      <Card v-if="showForm && canManage">
        <template #title>{{ t('Add batch') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <FormAlert :error="formError" />
            <form class="grid formgrid" novalidate @submit.prevent="create">
              <div class="field col-12 md:col-6">
                <label for="batch-unit">{{ t('Trade unit *') }}</label>
                <Select v-model="tradeUnitId" input-id="batch-unit" :options="tradeUnitOptions" option-label="label" option-value="value" :placeholder="t('Select trade unit')" />
              </div>
              <div class="field col-12 md:col-6">
                <label for="batch-intake">{{ t('Academic intake *') }}</label>
                <Select v-model="intakeId" input-id="batch-intake" :options="intakeOptions" option-label="label" option-value="value" :placeholder="t('Select intake')" />
              </div>
              <div class="field col-12 md:col-6">
                <label for="batch-code">{{ t('Batch code') }}</label>
                <InputText id="batch-code" v-model="batchCode" maxlength="50" fluid />
                <small>{{ t('Leave blank to generate automatically.') }}</small>
              </div>
              <div class="field col-12 md:col-6">
                <label for="batch-capacity">{{ t('Seat capacity') }}</label>
                <InputText id="batch-capacity" v-model="seatCapacity" type="number" min="1" max="60" fluid />
                <small>{{ t('Defaults to the seat matrix or sanctioned seats.') }}</small>
              </div>
              <div class="col-12 flex flex-wrap gap-2">
                <Button type="submit" :label="saving ? t('Saving…') : t('Save batch')" :disabled="saving" />
                <Button type="button" severity="secondary" :label="t('Cancel')" @click="showForm = false" />
              </div>
            </form>
          </div>
        </template>
      </Card>

      <Card>
        <template #title>{{ t('Institute batches') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <p v-if="loading && batches.length === 0" class="m-0">{{ t('Loading…') }}</p>
            <p v-else-if="batches.length === 0" class="m-0">{{ t('No batches yet.') }}</p>
            <DataTable v-else :value="batches">
              <Column :header="t('Batch code')"><template #body="{ data }"><code>{{ data.batch_code }}</code></template></Column>
              <Column :header="t('Trade')"><template #body="{ data }">{{ data.trade_name }}</template></Column>
              <Column :header="t('Unit')"><template #body="{ data }">{{ data.unit_no }}</template></Column>
              <Column :header="t('Session')"><template #body="{ data }">{{ data.session_label }} · {{ data.training_pattern }}</template></Column>
              <Column :header="t('Admission window')">
                <template #body="{ data }">{{ formatDate(data.admission_start_date) }} – {{ formatDate(data.admission_end_date) }}</template>
              </Column>
              <Column :header="t('Seat capacity')"><template #body="{ data }">{{ data.seat_capacity }}</template></Column>
              <Column :header="t('Status')"><template #body="{ data }"><Tag :value="t(data.status)" severity="info" /></template></Column>
            </DataTable>
          </div>
        </template>
      </Card>
    </template>
  </section>
</template>
