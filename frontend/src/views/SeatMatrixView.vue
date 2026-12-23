<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Select from 'primevue/select';
import { api } from '../api';
import type { AcademicSession, SeatMatrixBody, SeatMatrixRow, TradeUnit } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import SeatReservationCard from '../components/SeatReservationCard.vue';
import { t } from '../i18n';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();

interface Draft {
  seats: string;
  instructors: string;
}

const tradeUnits = ref<TradeUnit[]>([]);
const sessions = ref<AcademicSession[]>([]);
const sessionId = ref('');
const draft = ref<Record<number, Draft>>({});
const savedRows = ref<SeatMatrixRow[]>([]);
const loading = ref(false);
const saving = ref(false);
const error = ref<unknown>(null);
const formError = ref<unknown>(null);
const success = ref('');

const instituteId = computed(() => auth.activeInstituteId);
const canView = computed(() => instituteId.value !== null && auth.canInInstitute('setup.view', instituteId.value));
const canManage = computed(
  () => instituteId.value !== null && auth.canInInstitute('setup.manage', instituteId.value) && !auth.readOnly,
);

const sessionOptions = computed(() =>
  sessions.value.map((session) => ({
    value: String(session.id),
    label: `${session.label} (${session.session_code})`,
  })),
);

const totalSeats = computed(() =>
  tradeUnits.value.reduce((sum, unit) => sum + (Number(draft.value[unit.id]?.seats || 0) || 0), 0),
);

/** Client-side hints that mirror the server rules; the API still checks everything. */
const ruleProblems = computed<string[]>(() => {
  const problems: string[] = [];
  for (const unit of tradeUnits.value) {
    const entry = draft.value[unit.id] ?? { seats: '', instructors: '' };
    const seats = Number(entry.seats || 0);
    const instructors = Number(entry.instructors || 0);
    if (!Number.isInteger(seats) || seats < 0 || seats > unit.sanctioned_seats) {
      problems.push(
        t('Seats for {trade} unit {unit} must be 0 to {max}.', {
          trade: unit.trade_name,
          unit: unit.unit_no,
          max: unit.sanctioned_seats,
        }),
      );
    }
    if (seats > 0 && instructors < 1) {
      problems.push(t('{trade} unit {unit} has seats, so it needs at least one approved instructor.', {
        trade: unit.trade_name,
        unit: unit.unit_no,
      }));
    }
  }
  return problems;
});

/** Grows with each saved matrix, so the seats by category are read again. */
const revision = ref(0);
const hasMatrix = computed(() => savedRows.value.length > 0);

function emptyDraft(): Record<number, Draft> {
  return Object.fromEntries(tradeUnits.value.map((unit) => [unit.id, { seats: '', instructors: '' }]));
}

async function loadMatrix(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null || !sessionId.value) {
    draft.value = emptyDraft();
    savedRows.value = [];
    return;
  }
  try {
    const result = await api.listSeatMatrix(auth.activeOrgId, instituteId.value, Number(sessionId.value));
    savedRows.value = result.seatMatrix;
    const next = emptyDraft();
    for (const row of result.seatMatrix) {
      next[row.trade_unit_id] = { seats: String(row.seats_in_matrix), instructors: String(row.mapped_instructors) };
    }
    draft.value = next;
  } catch (err) {
    error.value = err;
  }
}

async function load(): Promise<void> {
  error.value = null;
  if (!auth.activeOrgId || instituteId.value === null || !canView.value) {
    tradeUnits.value = [];
    sessions.value = [];
    draft.value = {};
    return;
  }
  loading.value = true;
  try {
    const [unitList, sessionList] = await Promise.all([
      api.listTradeUnits(auth.activeOrgId, instituteId.value),
      api.listAcademicSessions(),
    ]);
    tradeUnits.value = unitList.tradeUnits;
    sessions.value = sessionList.sessions;
    if (!sessions.value.some((session) => String(session.id) === sessionId.value)) {
      sessionId.value = sessions.value[0] ? String(sessions.value[0].id) : '';
    }
    await loadMatrix();
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

function setDraft(unitId: number, field: keyof Draft, value: string): void {
  const current = draft.value[unitId] ?? { seats: '', instructors: '' };
  draft.value = { ...draft.value, [unitId]: { ...current, [field]: value } };
}

async function save(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null || !sessionId.value) return;
  formError.value = null;
  success.value = '';
  if (!sessions.value.some((session) => String(session.id) === sessionId.value)) {
    formError.value = new Error(t('Choose an academic session.'));
    return;
  }
  if (ruleProblems.value.length > 0) {
    formError.value = new Error(ruleProblems.value[0]);
    return;
  }
  saving.value = true;
  try {
    const body: SeatMatrixBody = {
      academic_session_id: Number(sessionId.value),
      rows: tradeUnits.value.map((unit) => ({
        trade_unit_id: unit.id,
        seats_in_matrix: Number(draft.value[unit.id]?.seats || 0),
        mapped_instructors: Number(draft.value[unit.id]?.instructors || 0),
      })),
    };
    await api.saveSeatMatrix(auth.activeOrgId, instituteId.value, body);
    success.value = t('Seat matrix saved.');
    revision.value += 1;
    await loadMatrix();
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
    formError.value = null;
    sessionId.value = '';
    void load();
  },
);

watch(sessionId, () => {
  success.value = '';
  formError.value = null;
  void loadMatrix();
});
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('Seat matrix') }}</h1>
        <p class="m-0 mt-1">
          {{ auth.activeInstitute?.official_name ?? t('No institute selected') }} ·
          {{ t('SIDH seats and approved instructors of each trade unit') }}
        </p>
      </div>
      <Button
        v-if="canManage && tradeUnits.length > 0 && sessionId"
        data-testid="seat-matrix-save"
        :label="saving ? t('Saving…') : t('Save seat matrix')"
        :disabled="saving || ruleProblems.length > 0"
        @click="save"
      />
    </div>

    <Card v-if="instituteId === null">
      <template #content>
        <div class="flex flex-column gap-3 align-items-start">
          <p class="m-0">{{ t('Select an institute in the header to manage the seat matrix.') }}</p>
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
        <p class="m-0">{{ t('You do not have permission to view the seat matrix for this institute.') }}</p>
      </template>
    </Card>

    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
      <FormAlert :error="error" />
      <FormAlert :error="formError" />

      <Card v-if="sessions.length === 0 || tradeUnits.length === 0">
        <template #content>
          <div class="flex flex-column gap-3 align-items-start">
            <p v-if="sessions.length === 0" class="m-0">
              {{ t('No academic session exists yet. Ask the platform administrator to add one.') }}
            </p>
            <p v-else class="m-0">{{ t('This institute has no trade units yet. Add a trade unit first.') }}</p>
            <Button
              v-if="tradeUnits.length === 0"
              as="router-link"
              :to="{ name: 'trade-units' }"
              severity="secondary"
              :label="t('Go to trade units')"
            />
          </div>
        </template>
      </Card>

      <template v-else>
        <Card>
          <template #content>
            <div class="flex flex-column gap-3">
              <div class="field m-0">
                <label for="seat-session">{{ t('Academic session') }}</label>
                <Select
                  v-model="sessionId"
                  input-id="seat-session"
                  data-testid="seat-matrix-session"
                  :options="sessionOptions"
                  option-label="label"
                  option-value="value"
                />
                <small>{{ t('The matrix is kept for each academic session.') }}</small>
              </div>
              <p v-if="!hasMatrix" class="m-0" data-testid="seat-matrix-empty">
                {{ t('No seat matrix is saved for this session yet.') }}
              </p>
            </div>
          </template>
        </Card>

        <Message
          v-if="ruleProblems.length > 0"
          severity="warn"
          :closable="false"
          role="alert"
          data-testid="seat-rule-warning"
        >
          <div class="flex flex-column gap-1">
            <span class="font-semibold">{{ t('Please fix these rules before saving:') }}</span>
            <ul class="m-0 pl-3">
              <li v-for="problem in ruleProblems" :key="problem">{{ problem }}</li>
            </ul>
          </div>
        </Message>

        <Card>
          <template #content>
            <div class="flex flex-column gap-3">
              <div class="flex flex-wrap align-items-center justify-content-between gap-2">
                <h2 class="m-0">{{ t('Seats per trade unit') }}</h2>
                <span class="text-sm">{{ t('Total seats in the matrix: {n}', { n: totalSeats }) }}</span>
              </div>
              <p v-if="loading && tradeUnits.length === 0" class="m-0">{{ t('Loading…') }}</p>
              <DataTable v-else :value="tradeUnits" data-testid="seat-matrix-table">
                <Column :header="t('Trade')">
                  <template #body="{ data }">{{ data.trade_name }}</template>
                </Column>
                <Column :header="t('Shift')">
                  <template #body="{ data }">
                    {{ data.shift_name }}
                    <div class="text-sm">{{ t('SIDH shift {n}', { n: data.sidh_shift_no }) }}</div>
                  </template>
                </Column>
                <Column :header="t('Unit')">
                  <template #body="{ data }">{{ t('Unit {n}', { n: data.unit_no }) }}</template>
                </Column>
                <Column :header="t('Sanctioned seats')">
                  <template #body="{ data }">{{ data.sanctioned_seats }}</template>
                </Column>
                <Column :header="t('Seats in matrix')">
                  <template #body="{ data }">
                    <InputText
                      :id="`seat-seats-${data.id}`"
                      :model-value="draft[data.id]?.seats ?? ''"
                      type="number"
                      min="0"
                      :max="data.sanctioned_seats"
                      step="1"
                      :disabled="!canManage"
                      :aria-label="t('Seats in matrix for {trade} unit {unit}', { trade: data.trade_name, unit: data.unit_no })"
                      :data-testid="`seat-seats-${data.id}`"
                      @update:model-value="setDraft(data.id, 'seats', $event ?? '')"
                    />
                  </template>
                </Column>
                <Column :header="t('Approved instructors')">
                  <template #body="{ data }">
                    <InputText
                      :id="`seat-instructors-${data.id}`"
                      :model-value="draft[data.id]?.instructors ?? ''"
                      type="number"
                      min="0"
                      max="20"
                      step="1"
                      :disabled="!canManage"
                      :aria-label="t('Approved instructors for {trade} unit {unit}', { trade: data.trade_name, unit: data.unit_no })"
                      :data-testid="`seat-instructors-${data.id}`"
                      @update:model-value="setDraft(data.id, 'instructors', $event ?? '')"
                    />
                    <div class="text-sm">{{ t('{n} mapped in the instructor list', { n: data.nims_mapped_instructors ?? 0 }) }}</div>
                  </template>
                </Column>
              </DataTable>
              <small>
                {{ t('Seats cannot be more than the sanctioned seats. A unit with seats needs at least one approved instructor.') }}
              </small>
            </div>
          </template>
        </Card>

        <SeatReservationCard v-if="auth.activeOrgId && sessionId" :org-id="auth.activeOrgId" :institute-id="instituteId" :session-id="Number(sessionId)" :revision="revision" />
      </template>
    </template>
  </section>
</template>
