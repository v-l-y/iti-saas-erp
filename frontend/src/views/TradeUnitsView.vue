<script setup lang="ts">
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
    problems.push('SIDH shifts 6, 7 and 8 are only for 6-month trades (session II).');
  }
  if ([3, 8].includes(shiftNo) && form.value.training_mode !== 'DST') {
    problems.push('Third shift (SIDH shift 3 or 8) is allowed only in DST mode.');
  }
  if (form.value.affiliated_from && form.value.affiliated_to && form.value.affiliated_to < form.value.affiliated_from) {
    problems.push('Affiliation end date cannot be before the start date.');
  }
  const unitNo = Number(form.value.unit_no);
  if (form.value.unit_no === '' || !Number.isInteger(unitNo) || unitNo < 1 || unitNo > 40) {
    problems.push('Unit number must be between 1 and 40.');
  }
  const seats = Number(form.value.sanctioned_seats);
  if (
    form.value.sanctioned_seats === '' ||
    !Number.isInteger(seats) ||
    seats < 1 ||
    seats > 60
  ) {
    problems.push('Sanctioned seats must be between 1 and 60.');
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
    formError.value = new Error('Choose a trade and a shift.');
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
      success.value = 'Trade unit added.';
      showForm.value = false;
    } else {
      const body: TradeUnitUpdateBody = {
        ...shared,
        status: originalDeAffiliated.value ? 'DE_AFFILIATED' : form.value.status,
      };
      await api.updateTradeUnit(auth.activeOrgId, instituteId.value, editingId.value, body);
      success.value = 'Trade unit saved.';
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
        <h1>Trade units (ITSU)</h1>
        <p class="muted">
          {{ auth.activeInstitute?.official_name ?? 'No institute selected' }} · affiliated trade
          units in each shift · ITSU = trade + shift + unit
        </p>
      </div>
      <button v-if="canManage && canView" type="button" class="btn btn-primary" @click="openAdd">
        Add trade unit
      </button>
    </div>

    <div v-if="instituteId === null" class="card empty-state">
      <p>Select an institute in the header to manage trade units.</p>
      <RouterLink v-if="auth.canOrg('institute.manage')" :to="{ name: 'institute-new' }" class="btn btn-primary">
        Add institute
      </RouterLink>
    </div>

    <div v-else-if="!canView" class="card">
      <p>You do not have permission to view trade units for this institute.</p>
    </div>

    <template v-else>
      <div v-if="success" class="alert alert-success" role="status">{{ success }}</div>
      <FormAlert :error="error" />

      <div v-if="showForm && canManage" class="card">
        <div class="section-head">
          <h2>{{ editingId === null ? 'Add trade unit (ITSU)' : 'Edit trade unit (ITSU)' }}</h2>
          <button type="button" class="btn btn-secondary btn-small" @click="closeForm">Close</button>
        </div>

        <div v-if="shifts.length === 0" class="alert alert-warning" role="status">
          <p class="alert-message">
            No shifts exist for this institute yet. Add a shift before adding a trade unit.
          </p>
          <RouterLink :to="{ name: 'shifts' }" class="btn btn-secondary btn-small">Go to shifts</RouterLink>
        </div>

        <div class="info-box" data-testid="sidh-rules">
          <h3>SIDH shift rules · SIDH शिफ्ट नियम</h3>
          <ul>
            <li>SIDH shift number must be 1, 2, 3, 6, 7 or 8.</li>
            <li>
              Shifts 6, 7 and 8 are allowed only for 6-month trades (session II).
              <span class="hindi">केवल 6 महीने के ट्रेड के लिए।</span>
            </li>
            <li>
              Third shift (SIDH shift 3 or 8) is allowed only in DST mode.
              <span class="hindi">तीसरी शिफ्ट केवल DST मोड में मान्य है।</span>
            </li>
            <li>Unit number 1–40; sanctioned seats 1–60; affiliation end date cannot be before the start date.</li>
            <li>A de-affiliated unit cannot be reactivated; record a new affiliation instead.</li>
          </ul>
        </div>

        <div v-if="ruleProblems.length > 0" class="alert alert-warning" role="alert" data-testid="rule-warning">
          <p class="alert-message">Please fix these rules before saving:</p>
          <ul>
            <li v-for="problem in ruleProblems" :key="problem">{{ problem }}</li>
          </ul>
        </div>

        <FormAlert :error="formError" />

        <form class="form-grid" novalidate @submit.prevent="save">
          <div class="field">
            <label for="tu-trade">Trade *</label>
            <select v-if="editingId === null" id="tu-trade" v-model="form.cts_trade_id" required>
              <option value="">Select trade</option>
              <option v-for="trade in trades" :key="trade.id" :value="String(trade.id)">
                {{ trade.name }}{{ trade.name_hi ? ` / ${trade.name_hi}` : '' }} ({{ trade.duration_months }} months)
              </option>
            </select>
            <input v-else id="tu-trade" :value="`${editingUnit?.trade_name ?? ''} (${editingUnit?.duration_months ?? ''} months)`" type="text" disabled />
            <p v-if="editingId !== null" class="hint">The trade of a trade unit cannot be changed.</p>
          </div>

          <div class="field">
            <label for="tu-shift">Institute shift *</label>
            <select id="tu-shift" v-model="form.shift_id" required :disabled="shifts.length === 0">
              <option value="">{{ shifts.length === 0 ? 'No shifts yet' : 'Select shift' }}</option>
              <option v-for="shift in shifts" :key="shift.id" :value="String(shift.id)">
                {{ shift.name }} ({{ shift.code }})
              </option>
            </select>
          </div>

          <div class="field">
            <label for="tu-sidh-shift">SIDH shift number *</label>
            <select id="tu-sidh-shift" v-model="form.sidh_shift_no" required>
              <option v-for="option in SIDH_SHIFT_OPTIONS" :key="option.value" :value="String(option.value)">
                {{ option.label }}
              </option>
            </select>
            <p class="hint">
              <template v-if="tradeDuration === 6">Selected trade is 6 months.</template>
              <template v-else-if="tradeDuration !== null">Selected trade is {{ tradeDuration }} months; shifts 6, 7 and 8 need a 6-month trade.</template>
            </p>
          </div>

          <div class="field">
            <label for="tu-unit-no">Unit number *</label>
            <input id="tu-unit-no" v-model="form.unit_no" type="number" min="1" max="40" step="1" required />
            <p class="hint">1 to 40</p>
          </div>

          <div class="field">
            <label for="tu-itsu-code">ITSU code</label>
            <input id="tu-itsu-code" v-model="form.itsu_code" type="text" maxlength="50" placeholder="As on NCVT MIS" />
          </div>

          <div class="field">
            <label for="tu-affiliation-body">Affiliation body *</label>
            <select id="tu-affiliation-body" v-model="form.affiliation_body" required>
              <option value="NCVT">NCVT (central)</option>
              <option value="SCVT">SCVT (state)</option>
            </select>
          </div>

          <div class="field">
            <label for="tu-training-mode">Training mode *</label>
            <select id="tu-training-mode" v-model="form.training_mode" required>
              <option value="REGULAR">REGULAR</option>
              <option value="DST">DST — Dual System of Training</option>
            </select>
          </div>

          <div class="field">
            <label for="tu-seats">Sanctioned seats *</label>
            <input id="tu-seats" v-model="form.sanctioned_seats" type="number" min="1" max="60" step="1" required />
            <p class="hint">1 to 60</p>
          </div>

          <div class="field field-wide">
            <label for="tu-order-ref">Affiliation order reference</label>
            <input id="tu-order-ref" v-model="form.affiliation_order_ref" type="text" maxlength="255" placeholder="DGT / state order number" />
          </div>

          <div class="field">
            <label for="tu-from">Affiliated from</label>
            <input id="tu-from" v-model="form.affiliated_from" type="date" />
          </div>

          <div class="field">
            <label for="tu-to">Affiliated to</label>
            <input id="tu-to" v-model="form.affiliated_to" type="date" />
          </div>

          <div v-if="editingId !== null" class="field">
            <label for="tu-status">Status</label>
            <select id="tu-status" v-model="form.status" :disabled="originalDeAffiliated">
              <option value="ACTIVE">ACTIVE</option>
              <option value="SUSPENDED">SUSPENDED</option>
              <option value="DE_AFFILIATED">DE_AFFILIATED</option>
            </select>
            <p v-if="originalDeAffiliated" class="hint">
              This unit is de-affiliated and cannot be reactivated; record a new affiliation instead.
            </p>
          </div>

          <div class="form-actions field-wide">
            <button type="submit" class="btn btn-primary" :disabled="saving || ruleProblems.length > 0 || shifts.length === 0">
              {{ saving ? 'Saving…' : editingId === null ? 'Add trade unit' : 'Save changes' }}
            </button>
            <button type="button" class="btn btn-secondary" :disabled="saving" @click="closeForm">Cancel</button>
          </div>
        </form>
      </div>

      <div class="card">
        <h2>Trade units</h2>
        <div v-if="loading && tradeUnits.length === 0" class="muted">Loading trade units…</div>
        <p v-else-if="tradeUnits.length === 0" class="muted">No trade units added yet.</p>
        <div v-else class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Trade</th>
                <th>Shift / SIDH</th>
                <th>Unit</th>
                <th>Affiliation</th>
                <th>Seats</th>
                <th>Valid</th>
                <th>Status</th>
                <th v-if="canManage">Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="unit in tradeUnits" :key="unit.id">
                <td>
                  <strong>{{ unit.trade_name }}</strong>
                  <div class="muted small">{{ unit.trade_type }} · {{ unit.duration_months }} months</div>
                </td>
                <td>
                  {{ unit.shift_name }}
                  <div class="muted small">SIDH shift {{ unit.sidh_shift_no }}</div>
                </td>
                <td>
                  Unit {{ unit.unit_no }}
                  <div v-if="unit.itsu_code" class="muted small"><code>{{ unit.itsu_code }}</code></div>
                </td>
                <td>
                  {{ unit.affiliation_body }} · {{ unit.training_mode }}
                </td>
                <td>{{ unit.sanctioned_seats }}</td>
                <td>
                  {{ unit.affiliated_from ?? '—' }}
                  <div class="muted small">to {{ unit.affiliated_to ?? '—' }}</div>
                </td>
                <td>
                  <span class="badge" :class="statusClass(unit.status)">{{ unit.status }}</span>
                </td>
                <td v-if="canManage">
                  <button type="button" class="btn btn-secondary btn-small" @click="openEdit(unit)">Edit</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </section>
</template>
