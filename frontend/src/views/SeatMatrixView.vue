<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { api } from '../api';
import type { AcademicSession, SeatMatrixBody, SeatMatrixRow, TradeUnit } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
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
  <section class="page">
    <div class="page-head">
      <div>
        <h1>{{ t('Seat matrix') }}</h1>
        <p class="muted">
          {{ auth.activeInstitute?.official_name ?? t('No institute selected') }} ·
          {{ t('SIDH seats and approved instructors of each trade unit') }}
        </p>
      </div>
      <button
        v-if="canManage && tradeUnits.length > 0 && sessionId"
        type="button"
        class="btn btn-primary"
        data-testid="seat-matrix-save"
        :disabled="saving || ruleProblems.length > 0"
        @click="save"
      >
        {{ saving ? t('Saving…') : t('Save seat matrix') }}
      </button>
    </div>

    <div v-if="instituteId === null" class="card empty-state">
      <p>{{ t('Select an institute in the header to manage the seat matrix.') }}</p>
      <RouterLink v-if="auth.canOrg('institute.manage')" :to="{ name: 'institute-new' }" class="btn btn-primary">
        {{ t('Add institute') }}
      </RouterLink>
    </div>

    <div v-else-if="!canView" class="card">
      <p>{{ t('You do not have permission to view the seat matrix for this institute.') }}</p>
    </div>

    <template v-else>
      <div v-if="success" class="alert alert-success" role="status">{{ success }}</div>
      <FormAlert :error="error" />
      <FormAlert :error="formError" />

      <div v-if="sessions.length === 0 || tradeUnits.length === 0" class="card">
        <p v-if="sessions.length === 0" class="muted">{{ t('No academic session exists yet. Ask the platform administrator to add one.') }}</p>
        <p v-else class="muted">{{ t('This institute has no trade units yet. Add a trade unit first.') }}</p>
        <RouterLink v-if="tradeUnits.length === 0" :to="{ name: 'trade-units' }" class="btn btn-secondary">
          {{ t('Go to trade units') }}
        </RouterLink>
      </div>

      <template v-else>
        <div class="card">
          <div class="field">
            <label for="seat-session">{{ t('Academic session') }}</label>
            <select id="seat-session" v-model="sessionId" data-testid="seat-matrix-session">
              <option v-for="session in sessions" :key="session.id" :value="String(session.id)">
                {{ session.label }} ({{ session.session_code }})
              </option>
            </select>
            <p class="hint">{{ t('The matrix is kept for each academic session.') }}</p>
          </div>
          <p v-if="!hasMatrix" class="muted" data-testid="seat-matrix-empty">
            {{ t('No seat matrix is saved for this session yet.') }}
          </p>
        </div>

        <div v-if="ruleProblems.length > 0" class="alert alert-warning" role="alert" data-testid="seat-rule-warning">
          <p class="alert-message">{{ t('Please fix these rules before saving:') }}</p>
          <ul>
            <li v-for="problem in ruleProblems" :key="problem">{{ problem }}</li>
          </ul>
        </div>

        <div class="card">
          <div class="section-head">
            <h2>{{ t('Seats per trade unit') }}</h2>
            <span class="muted">{{ t('Total seats in the matrix: {n}', { n: totalSeats }) }}</span>
          </div>
          <div v-if="loading && tradeUnits.length === 0" class="muted">{{ t('Loading…') }}</div>
          <div v-else class="table-wrap">
            <table class="data-table" data-testid="seat-matrix-table">
              <thead>
                <tr>
                  <th>{{ t('Trade') }}</th>
                  <th>{{ t('Shift') }}</th>
                  <th>{{ t('Unit') }}</th>
                  <th>{{ t('Sanctioned seats') }}</th>
                  <th>{{ t('Seats in matrix') }}</th>
                  <th>{{ t('Approved instructors') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="unit in tradeUnits" :key="unit.id">
                  <td>{{ unit.trade_name }}</td>
                  <td>
                    {{ unit.shift_name }}
                    <div class="muted small">{{ t('SIDH shift {n}', { n: unit.sidh_shift_no }) }}</div>
                  </td>
                  <td>{{ t('Unit {n}', { n: unit.unit_no }) }}</td>
                  <td>{{ unit.sanctioned_seats }}</td>
                  <td>
                    <input
                      :id="`seat-seats-${unit.id}`"
                      :value="draft[unit.id]?.seats ?? ''"
                      type="number"
                      min="0"
                      :max="unit.sanctioned_seats"
                      step="1"
                      :disabled="!canManage"
                      :aria-label="t('Seats in matrix for {trade} unit {unit}', { trade: unit.trade_name, unit: unit.unit_no })"
                      :data-testid="`seat-seats-${unit.id}`"
                      @input="setDraft(unit.id, 'seats', ($event.target as HTMLInputElement).value)"
                    />
                  </td>
                  <td>
                    <input
                      :id="`seat-instructors-${unit.id}`"
                      :value="draft[unit.id]?.instructors ?? ''"
                      type="number"
                      min="0"
                      max="20"
                      step="1"
                      :disabled="!canManage"
                      :aria-label="t('Approved instructors for {trade} unit {unit}', { trade: unit.trade_name, unit: unit.unit_no })"
                      :data-testid="`seat-instructors-${unit.id}`"
                      @input="setDraft(unit.id, 'instructors', ($event.target as HTMLInputElement).value)"
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="hint">
            {{ t('Seats cannot be more than the sanctioned seats. A unit with seats needs at least one approved instructor.') }}
          </p>
        </div>
      </template>
    </template>
  </section>
</template>
