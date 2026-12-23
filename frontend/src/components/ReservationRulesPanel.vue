<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Select from 'primevue/select';
import { api } from '../api';
import type { ReservationShare, State } from '../api/types';
import FormAlert from './FormAlert.vue';
import { indianToday } from '../format';
import { t } from '../i18n';

const states = ref<State[]>([]);
const stateId = ref<number | null>(null);
const year = ref(indianToday().slice(0, 4));
const source = ref('');
const categories = ref<(ReservationShare & { value: string })[]>([]);
const quotas = ref<(ReservationShare & { value: string })[]>([]);
const error = ref<unknown>(null);
const success = ref('');
const saving = ref(false);
/** Locks the fields: the answer replaces them, and would wipe what was typed meanwhile. */
const loading = ref(false);

const total = computed(() => categories.value.reduce((n, c) => n + Math.round((Number(c.value) || 0) * 100), 0) / 100);
const yearValid = computed(() => /^20\d\d$/.test(year.value));

let latest = 0;
async function load(): Promise<void> {
  const ticket = ++latest;
  if (stateId.value === null || !yearValid.value) return;
  error.value = null;
  loading.value = true;
  try {
    const result = await api.reservationRules(stateId.value, Number(year.value));
    if (ticket !== latest) return;
    const editable = (list: ReservationShare[]) => list.map((c) => ({ ...c, value: c.percentage === null ? '' : String(Number(c.percentage)) }));
    categories.value = editable(result.categories);
    quotas.value = editable(result.quotas);
    source.value = result.source_reference ?? '';
  } catch (err) {
    if (ticket === latest) error.value = err;
  } finally {
    if (ticket === latest) loading.value = false;
  }
}

async function save(): Promise<void> {
  if (stateId.value === null) return;
  error.value = null;
  success.value = '';
  saving.value = true;
  const filled = (list: typeof categories.value) => list.filter((c) => Number(c.value) > 0).map((c) => ({ id: c.id, percentage: Number(c.value) }));
  try {
    await api.saveReservationRules({
      state_id: stateId.value, admission_year: Number(year.value), source_reference: source.value.trim(),
      categories: filled(categories.value).map((c) => ({ reservation_category_id: c.id, percentage: c.percentage })),
      quotas: filled(quotas.value).map((q) => ({ horizontal_quota_id: q.id, percentage: q.percentage })),
    });
    success.value = t('Saved.');
  } catch (err) {
    error.value = err;
  } finally {
    saving.value = false;
  }
}

onMounted(async () => {
  try {
    states.value = (await api.listStates()).states;
  } catch (err) {
    error.value = err;
  }
});
watch([stateId, year], () => {
  success.value = '';
  void load();
});
</script>

<template>
  <Card data-testid="reservation-rules">
    <template #title>{{ t('Reservation by state and year') }}</template>
    <template #content>
      <form class="flex flex-column gap-3" novalidate @submit.prevent="save">
        <p class="m-0">{{ t('Percentages from the prospectus of the state. Admissions of a year accept only the categories entered for it.') }}</p>
        <FormAlert :error="error" />
        <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
        <div class="grid formgrid">
          <div class="field col-12 md:col-4">
            <label for="rr-state">{{ t('State') }}</label>
            <Select v-model="stateId" input-id="rr-state" :options="states" option-label="name" option-value="id" filter fluid :placeholder="t('Select state')" />
          </div>
          <div class="field col-12 md:col-2">
            <label for="rr-year">{{ t('Admission year') }}</label>
            <InputText id="rr-year" v-model="year" inputmode="numeric" maxlength="4" fluid />
          </div>
          <div class="field col-12 md:col-6">
            <label for="rr-source">{{ t('Source order reference') }} *</label>
            <InputText id="rr-source" v-model="source" :disabled="loading" maxlength="255" fluid />
          </div>
        </div>
        <template v-if="stateId !== null">
        <h3 class="m-0">{{ t('Categories (together 100%)') }}</h3>
        <div class="grid formgrid">
          <div v-for="c in categories" :key="c.id" class="field col-6 md:col-3">
            <label :for="`rr-cat-${c.code}`">{{ c.name }} ({{ c.code }})</label>
            <InputText :id="`rr-cat-${c.code}`" v-model="c.value" :disabled="loading" type="number" min="0" max="100" step="0.01" fluid />
          </div>
        </div>
        <p class="m-0" :class="{ 'font-bold': total !== 100 }" data-testid="reservation-total">{{ t('Total: {total}%', { total }) }}</p>
        <template v-if="quotas.length > 0">
          <h3 class="m-0">{{ t('Quotas across all categories') }}</h3>
          <div class="grid formgrid">
            <div v-for="q in quotas" :key="q.id" class="field col-6 md:col-3">
              <label :for="`rr-quota-${q.code}`">{{ q.name }} ({{ q.code }})</label>
              <InputText :id="`rr-quota-${q.code}`" v-model="q.value" :disabled="loading" type="number" min="0" max="100" step="0.01" fluid />
            </div>
          </div>
        </template>
        <div><Button type="submit" :label="saving ? t('Saving…') : t('Save')" :disabled="saving || loading || !yearValid || total !== 100" /></div>
        </template>
      </form>
    </template>
  </Card>
</template>
