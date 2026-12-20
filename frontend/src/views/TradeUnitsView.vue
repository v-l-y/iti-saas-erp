<script setup lang="ts">
import { t } from '../i18n';
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { api } from '../api';
import type {
  AffiliationBody,
  Shift,
  Trade,
  TradeUnit,
  TradeUnitCreateBody,
  TradeUnitStatus,
  TradeUnitUpdateBody,
  TrainingMode,
} from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();

const SIDH_SHIFT_OPTIONS: { value: number; label: string }[] = [
  { value: 1, label: '1 — Shift 1' },
  { value: 2, label: '2 — Shift 2' },
  { value: 3, label: '3 — Third shift (DST only)' },
  { value: 6, label: '6 — 6-month session II, shift 1' },
  { value: 7, label: '7 — 6-month session II, shift 2' },
  { value: 8, label: '8 — 6-month session II, third shift (DST only)' },
];

const tradeUnits = ref<TradeUnit[]>([]);
const shifts = ref<Shift[]>([]);
const trades = ref<Trade[]>([]);
const loading = ref(false);
const error = ref<unknown>(null);
const success = ref('');

interface TradeUnitForm {
  cts_trade_id: string;
  shift_id: string;
  sidh_shift_no: string;
  unit_no: string;
  itsu_code: string;
  affiliation_body: AffiliationBody;
  training_mode: TrainingMode;
  affiliation_order_ref: string;
  affiliated_from: string;
  affiliated_to: string;
  sanctioned_seats: string;
  status: TradeUnitStatus;
}

function emptyForm(): TradeUnitForm {
  return {
    cts_trade_id: '',
    shift_id: '',
    sidh_shift_no: '1',
    unit_no: '1',
    itsu_code: '',
    affiliation_body: 'NCVT',
    training_mode: 'REGULAR',
    affiliation_order_ref: '',
    affiliated_from: '',
    affiliated_to: '',
    sanctioned_seats: '20',
    status: 'ACTIVE',
  };
}

const showForm = ref(false);
const editingId = ref<number | null>(null);
const form = ref<TradeUnitForm>(emptyForm());
const formError = ref<unknown>(null);
const saving = ref(false);

const instituteId = computed(() => auth.activeInstituteId);
const canView = computed(
  () => instituteId.value !== null && auth.canInInstitute('setup.view', instituteId.value),
);
const canManage = computed(
  () => instituteId.value !== null && auth.canInInstitute('setup.manage', instituteId.value),
);

const editingUnit = computed(() => tradeUnits.value.find((u) => u.id === editingId.value) ?? null);
const originalDeAffiliated = computed(() => editingUnit.value?.status === 'DE_AFFILIATED');

/** Trade duration for the current form, used for the SIDH shift 6/7/8 hint. */
const tradeDuration = computed<number | null>(() => {
  if (form.value.cts_trade_id) {
    const trade = trades.value.find((t) => String(t.id) === form.value.cts_trade_id);
    if (trade) return trade.duration_months;
  }
  if (editingUnit.value) return editingUnit.value.duration_months;
  return null;
});

/** Client-side hints that mirror documented server rules; the API still checks everything. */
const ruleProblems = computed<string[]>(() => {
  const problems: string[] = [];
  const shiftNo = Number(form.value.sidh_shift_no);
  const duration = tradeDuration.value;

  if ([6, 7, 8].includes(shiftNo) && duration !== null && duration !== 6) {
    problems.push(t('SIDH shifts 6, 7 and 8 are only for 6-month trades (session II).'));
  }
  if ([3, 8].includes(shiftNo) && form.value.training_mode !== 'DST') {
    problems.push(t('Third shift (SIDH shift 3 or 8) is allowed only in DST mode.'));
  }
  if (form.value.affiliated_from && form.value.affiliated_to && form.value.affiliated_to < form.value.affiliated_from) {
    problems.push(t('Affiliation end date cannot be before the start date.'));
  }
  const unitNo = Number(form.value.unit_no);
  if (form.value.unit_no === '' || !Number.isInteger(unitNo) || unitNo < 1 || unitNo > 40) {
    problems.push(t('Unit number must be between 1 and 40.'));
  }
  const seats = Number(form.value.sanctioned_seats);
  if (
    form.value.sanctioned_seats === '' ||
    !Number.isInteger(seats) ||
    seats < 1 ||
    seats > 60
  ) {
    problems.push(t('Sanctioned seats must be between 1 and 60.'));
  }
  return problems;
});

function nullableText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function statusClass(status: string): string {
  return `badge-${status.toLowerCase().replace(/_/g, '-')}`;
}

async function load(): Promise<void> {
  error.value = null;
  if (!auth.activeOrgId || instituteId.value === null || !canView.value) {
    tradeUnits.value = [];
    shifts.value = [];
    return;
  }
  loading.value = true;
  try {
    const [unitsResult, shiftsResult, tradesResult] = await Promise.all([
      api.listTradeUnits(auth.activeOrgId, instituteId.value),
      api.listShifts(auth.activeOrgId, instituteId.value),
      api.listTrades(),
    ]);
    tradeUnits.value = unitsResult.tradeUnits;
    shifts.value = shiftsResult.shifts;
    trades.value = tradesResult.trades;
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

function openAdd(): void {
  editingId.value = null;
  form.value = emptyForm();
  if (trades.value[0]) form.value.cts_trade_id = String(trades.value[0].id);
  if (shifts.value[0]) form.value.shift_id = String(shifts.value[0].id);
  formError.value = null;
  success.value = '';
  showForm.value = true;
}

function openEdit(unit: TradeUnit): void {
  editingId.value = unit.id;
  form.value = {
    cts_trade_id: String(unit.cts_trade_id),
    shift_id: String(unit.shift_id),
    sidh_shift_no: String(unit.sidh_shift_no),
    unit_no: String(unit.unit_no),
    itsu_code: unit.itsu_code ?? '',
    affiliation_body: unit.affiliation_body,
    training_mode: unit.training_mode,
    affiliation_order_ref: unit.affiliation_order_ref ?? '',
    affiliated_from: unit.affiliated_from ?? '',
    affiliated_to: unit.affiliated_to ?? '',
    sanctioned_seats: String(unit.sanctioned_seats),
    status: unit.status,
  };
  formError.value = null;
  success.value = '';
  showForm.value = true;
}

function closeForm(): void {
  showForm.value = false;
  editingId.value = null;
  formError.value = null;
}

async function save(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  formError.value = null;

  if (!form.value.cts_trade_id || !form.value.shift_id) {
    formError.value = new Error(t('Choose a trade and a shift.'));
    return;
  }
  if (ruleProblems.value.length > 0) {
    formError.value = new Error(ruleProblems.value[0]);
    return;
  }

  saving.value = true;
  try {
    const shared = {
      shift_id: Number(form.value.shift_id),
      sidh_shift_no: Number(form.value.sidh_shift_no) as 1 | 2 | 3 | 6 | 7 | 8,
      unit_no: Number(form.value.unit_no),
      itsu_code: nullableText(form.value.itsu_code),
      affiliation_body: form.value.affiliation_body,
      training_mode: form.value.training_mode,
      affiliation_order_ref: nullableText(form.value.affiliation_order_ref),
      affiliated_from: nullableText(form.value.affiliated_from),
      affiliated_to: nullableText(form.value.affiliated_to),
      sanctioned_seats: Number(form.value.sanctioned_seats),
    };

    if (editingId.value === null) {
      const body: TradeUnitCreateBody = {
        ...shared,
        cts_trade_id: Number(form.value.cts_trade_id),
      };
      await api.createTradeUnit(auth.activeOrgId, instituteId.value, body);
      success.value = t('Trade unit added.');
      showForm.value = false;
    } else {
      const body: TradeUnitUpdateBody = {
        ...shared,
        status: originalDeAffiliated.value ? 'DE_AFFILIATED' : form.value.status,
      };
      await api.updateTradeUnit(auth.activeOrgId, instituteId.value, editingId.value, body);
      success.value = t('Trade unit saved.');
      showForm.value = false;
      editingId.value = null;
    }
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
    editingId.value = null;
    formError.value = null;
    void load();
  },
);
</script>

<template>
  <section class="page">
    <div class="page-head">
      <div>
        <h1>{{ t('Trade units (ITSU)') }}</h1>
        <p class="muted">
          {{ auth.activeInstitute?.official_name ?? t('No institute selected') }} · {{ t('affiliated trade units in each shift') }} · {{ t('ITSU = trade + shift + unit') }}
        </p>
      </div>
      <button v-if="canManage && canView" type="button" class="btn btn-primary" @click="openAdd">
        {{ t('Add trade unit') }}
      </button>
    </div>

    <div v-if="instituteId === null" class="card empty-state">
      <p>{{ t('Select an institute in the header to manage trade units.') }}</p>
      <RouterLink v-if="auth.canOrg('institute.manage')" :to="{ name: 'institute-new' }" class="btn btn-primary">
        {{ t('Add institute') }}
      </RouterLink>
    </div>

    <div v-else-if="!canView" class="card">
      <p>{{ t('You do not have permission to view trade units for this institute.') }}</p>
    </div>

    <template v-else>
      <div v-if="success" class="alert alert-success" role="status">{{ success }}</div>
      <FormAlert :error="error" />

      <div v-if="showForm && canManage" class="card">
        <div class="section-head">
          <h2>{{ editingId === null ? t('Add trade unit (ITSU)') : t('Edit trade unit (ITSU)') }}</h2>
          <button type="button" class="btn btn-secondary btn-small" @click="closeForm">{{ t('Close') }}</button>
        </div>

        <div v-if="shifts.length === 0" class="alert alert-warning" role="status">
          <p class="alert-message">
            {{ t('No shifts exist for this institute yet. Add a shift before adding a trade unit.') }}
          </p>
          <RouterLink :to="{ name: 'shifts' }" class="btn btn-secondary btn-small">{{ t('Go to shifts') }}</RouterLink>
        </div>

        <div class="info-box" data-testid="sidh-rules">
          <h3>{{ t('SIDH shift rules') }}</h3>
          <ul>
            <li>{{ t('SIDH shift number must be 1, 2, 3, 6, 7 or 8.') }}</li>
            <li>
              {{ t('Shifts 6, 7 and 8 are allowed only for 6-month trades (session II).') }}
            </li>
            <li>
              {{ t('Third shift (SIDH shift 3 or 8) is allowed only in DST mode.') }}
            </li>
            <li>{{ t('Unit number 1–40; sanctioned seats 1–60; affiliation end date cannot be before the start date.') }}</li>
            <li>{{ t('A de-affiliated unit cannot be reactivated; record a new affiliation instead.') }}</li>
          </ul>
        </div>

        <div v-if="ruleProblems.length > 0" class="alert alert-warning" role="alert" data-testid="rule-warning">
          <p class="alert-message">{{ t('Please fix these rules before saving:') }}</p>
          <ul>
            <li v-for="problem in ruleProblems" :key="problem">{{ problem }}</li>
          </ul>
        </div>

        <FormAlert :error="formError" />

        <form class="form-grid" novalidate @submit.prevent="save">
          <div class="field">
            <label for="tu-trade">{{ t('Trade *') }}</label>
            <select v-if="editingId === null" id="tu-trade" v-model="form.cts_trade_id" required>
              <option value="">{{ t('Select trade') }}</option>
              <option v-for="trade in trades" :key="trade.id" :value="String(trade.id)">
                {{ trade.name }}{{ trade.name_hi ? ` / ${trade.name_hi}` : '' }} ({{ t('{n} months', { n: trade.duration_months }) }})
              </option>
            </select>
            <input v-else id="tu-trade" :value="`${editingUnit?.trade_name ?? ''} (${editingUnit?.duration_months ?? ''} months)`" type="text" disabled />
            <p v-if="editingId !== null" class="hint">{{ t('The trade of a trade unit cannot be changed.') }}</p>
          </div>

          <div class="field">
            <label for="tu-shift">{{ t('Institute shift *') }}</label>
            <select id="tu-shift" v-model="form.shift_id" required :disabled="shifts.length === 0">
              <option value="">{{ shifts.length === 0 ? t('No shifts yet') : t('Select shift') }}</option>
              <option v-for="shift in shifts" :key="shift.id" :value="String(shift.id)">
                {{ shift.name }} ({{ shift.code }})
              </option>
            </select>
          </div>

          <div class="field">
            <label for="tu-sidh-shift">{{ t('SIDH shift number *') }}</label>
            <select id="tu-sidh-shift" v-model="form.sidh_shift_no" required>
              <option v-for="option in SIDH_SHIFT_OPTIONS" :key="option.value" :value="String(option.value)">
                {{ option.label }}
              </option>
            </select>
            <p class="hint">
              <template v-if="tradeDuration === 6">{{ t('Selected trade is 6 months.') }}</template>
              <template v-else-if="tradeDuration !== null">{{ t('Selected trade is {n} months; shifts 6, 7 and 8 need a 6-month trade.', { n: tradeDuration ?? '' }) }}</template>
            </p>
          </div>

          <div class="field">
            <label for="tu-unit-no">{{ t('Unit number *') }}</label>
            <input id="tu-unit-no" v-model="form.unit_no" type="number" min="1" max="40" step="1" required />
            <p class="hint">{{ t('1 to 40') }}</p>
          </div>

          <div class="field">
            <label for="tu-itsu-code">{{ t('ITSU code') }}</label>
            <input id="tu-itsu-code" v-model="form.itsu_code" type="text" maxlength="50" :placeholder="t('As on NCVT MIS')" />
          </div>

          <div class="field">
            <label for="tu-affiliation-body">{{ t('Affiliation body *') }}</label>
            <select id="tu-affiliation-body" v-model="form.affiliation_body" required>
              <option value="NCVT">{{ t('NCVT (central)') }}</option>
              <option value="SCVT">{{ t('SCVT (state)') }}</option>
            </select>
          </div>

          <div class="field">
            <label for="tu-training-mode">{{ t('Training mode *') }}</label>
            <select id="tu-training-mode" v-model="form.training_mode" required>
              <option value="REGULAR">{{ t('REGULAR') }}</option>
              <option value="DST">{{ t('DST — Dual System of Training') }}</option>
            </select>
          </div>

          <div class="field">
            <label for="tu-seats">{{ t('Sanctioned seats *') }}</label>
            <input id="tu-seats" v-model="form.sanctioned_seats" type="number" min="1" max="60" step="1" required />
            <p class="hint">{{ t('1 to 60') }}</p>
          </div>

          <div class="field field-wide">
            <label for="tu-order-ref">{{ t('Affiliation order reference') }}</label>
            <input id="tu-order-ref" v-model="form.affiliation_order_ref" type="text" maxlength="255" :placeholder="t('DGT / state order number')" />
          </div>

          <div class="field">
            <label for="tu-from">{{ t('Affiliated from') }}</label>
            <input id="tu-from" v-model="form.affiliated_from" type="date" />
          </div>

          <div class="field">
            <label for="tu-to">{{ t('Affiliated to') }}</label>
            <input id="tu-to" v-model="form.affiliated_to" type="date" />
          </div>

          <div v-if="editingId !== null" class="field">
            <label for="tu-status">{{ t('Status') }}</label>
            <select id="tu-status" v-model="form.status" :disabled="originalDeAffiliated">
              <option value="ACTIVE">{{ t('ACTIVE') }}</option>
              <option value="SUSPENDED">{{ t('SUSPENDED') }}</option>
              <option value="DE_AFFILIATED">{{ t('DE_AFFILIATED') }}</option>
            </select>
            <p v-if="originalDeAffiliated" class="hint">
              {{ t('This unit is de-affiliated and cannot be reactivated; record a new affiliation instead.') }}
            </p>
          </div>

          <div class="form-actions field-wide">
            <button type="submit" class="btn btn-primary" :disabled="saving || ruleProblems.length > 0 || shifts.length === 0">
              {{ saving ? t('Saving…') : editingId === null ? t('Add trade unit') : t('Save changes') }}
            </button>
            <button type="button" class="btn btn-secondary" :disabled="saving" @click="closeForm">{{ t('Cancel') }}</button>
          </div>
        </form>
      </div>

      <div class="card">
        <h2>{{ t('Trade units') }}</h2>
        <div v-if="loading && tradeUnits.length === 0" class="muted">{{ t('Loading trade units…') }}</div>
        <p v-else-if="tradeUnits.length === 0" class="muted">{{ t('No trade units added yet.') }}</p>
        <div v-else class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>{{ t('Trade') }}</th>
                <th>{{ t('Shift / SIDH') }}</th>
                <th>{{ t('Unit') }}</th>
                <th>{{ t('Affiliation') }}</th>
                <th>{{ t('Seats') }}</th>
                <th>{{ t('Valid') }}</th>
                <th>{{ t('Status') }}</th>
                <th v-if="canManage">{{ t('Actions') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="unit in tradeUnits" :key="unit.id">
                <td>
                  <strong>{{ unit.trade_name }}</strong>
                  <div class="muted small">{{ t(unit.trade_type) }} · {{ t('{n} months', { n: unit.duration_months }) }}</div>
                </td>
                <td>
                  {{ unit.shift_name }}
                  <div class="muted small">{{ t('SIDH shift {n}', { n: unit.sidh_shift_no }) }}</div>
                </td>
                <td>
                  {{ t('Unit {n}', { n: unit.unit_no }) }}
                  <div v-if="unit.itsu_code" class="muted small"><code>{{ unit.itsu_code }}</code></div>
                </td>
                <td>
                  {{ unit.affiliation_body }} · {{ unit.training_mode }}
                </td>
                <td>{{ unit.sanctioned_seats }}</td>
                <td>
                  {{ unit.affiliated_from ?? '—' }}
                  <div class="muted small">{{ t('to {date}', { date: unit.affiliated_to ?? '—' }) }}</div>
                </td>
                <td>
                  <span class="badge" :class="statusClass(unit.status)">{{ t(unit.status) }}</span>
                </td>
                <td v-if="canManage">
                  <button type="button" class="btn btn-secondary btn-small" @click="openEdit(unit)">{{ t('Edit') }}</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </section>
</template>
