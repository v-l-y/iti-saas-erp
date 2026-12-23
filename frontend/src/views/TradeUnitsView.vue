<script setup lang="ts">
import { vReveal } from '../reveal';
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

const tradeSelectOptions = computed(() => [
  { value: '', label: t('Select trade') },
  ...trades.value.map((trade) => ({
    value: String(trade.id),
    label: `${trade.name}${trade.name_hi ? ` / ${trade.name_hi}` : ''} (${t('{n} months', { n: trade.duration_months })})`,
  })),
]);
const shiftSelectOptions = computed(() => [
  { value: '', label: shifts.value.length === 0 ? t('No shifts yet') : t('Select shift') },
  ...shifts.value.map((shift) => ({ value: String(shift.id), label: `${shift.name} (${shift.code})` })),
]);
const sidhSelectOptions = SIDH_SHIFT_OPTIONS.map((option) => ({
  value: String(option.value),
  label: option.label,
}));
const affiliationBodyOptions = computed(() => [
  { value: 'NCVT', label: t('NCVT (central)') },
  { value: 'SCVT', label: t('SCVT (state)') },
]);
const trainingModeOptions = computed(() => [
  { value: 'REGULAR', label: t('REGULAR') },
  { value: 'DST', label: t('DST — Dual System of Training') },
]);
const statusOptions = computed(() => [
  { value: 'ACTIVE', label: t('ACTIVE') },
  { value: 'SUSPENDED', label: t('SUSPENDED') },
  { value: 'DE_AFFILIATED', label: t('DE_AFFILIATED') },
]);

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
    const trade = trades.value.find((tr) => String(tr.id) === form.value.cts_trade_id);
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

function statusSeverity(status: string): 'success' | 'warn' | 'danger' | 'secondary' {
  if (status === 'ACTIVE') return 'success';
  if (status === 'SUSPENDED') return 'warn';
  if (status === 'DE_AFFILIATED') return 'danger';
  return 'secondary';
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
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('Trade units (ITSU)') }}</h1>
        <p class="m-0 mt-1">
          {{ auth.activeInstitute?.official_name ?? t('No institute selected') }} · {{ t('affiliated trade units in each shift') }} · {{ t('ITSU = trade + shift + unit') }}
        </p>
      </div>
      <Button v-if="canManage && canView" :label="t('Add trade unit')" @click="openAdd" />
    </div>

    <Card v-if="instituteId === null">
      <template #content>
        <div class="flex flex-column gap-3 align-items-start">
          <p class="m-0">{{ t('Select an institute in the header to manage trade units.') }}</p>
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
        <p class="m-0">{{ t('You do not have permission to view trade units for this institute.') }}</p>
      </template>
    </Card>

    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
      <FormAlert :error="error" />

      <Card v-if="showForm && canManage" v-reveal>
        <template #title>
          <div class="flex flex-wrap align-items-center justify-content-between gap-2">
            <span>{{ editingId === null ? t('Add trade unit (ITSU)') : t('Edit trade unit (ITSU)') }}</span>
            <Button size="small" severity="secondary" :label="t('Close')" @click="closeForm" />
          </div>
        </template>
        <template #content>
          <div class="flex flex-column gap-3">
            <Message v-if="shifts.length === 0" severity="warn" :closable="false" role="status">
              <div class="flex flex-column gap-2 align-items-start">
                <span class="font-semibold">
                  {{ t('No shifts exist for this institute yet. Add a shift before adding a trade unit.') }}
                </span>
                <Button as="router-link" :to="{ name: 'shifts' }" size="small" severity="secondary" :label="t('Go to shifts')" />
              </div>
            </Message>

            <div class="p-2 border-1 border-round" data-testid="sidh-rules">
              <h3 class="mt-0">{{ t('SIDH shift rules') }}</h3>
              <ul class="m-0 pl-3">
                <li>{{ t('SIDH shift number must be 1, 2, 3, 6, 7 or 8.') }}</li>
                <li>{{ t('Shifts 6, 7 and 8 are allowed only for 6-month trades (session II).') }}</li>
                <li>{{ t('Third shift (SIDH shift 3 or 8) is allowed only in DST mode.') }}</li>
                <li>{{ t('Unit number 1–40; sanctioned seats 1–60; affiliation end date cannot be before the start date.') }}</li>
                <li>{{ t('A de-affiliated unit cannot be reactivated; record a new affiliation instead.') }}</li>
              </ul>
            </div>

            <Message
              v-if="ruleProblems.length > 0"
              severity="warn"
              :closable="false"
              role="alert"
              data-testid="rule-warning"
            >
              <div class="flex flex-column gap-1">
                <span class="font-semibold">{{ t('Please fix these rules before saving:') }}</span>
                <ul class="m-0 pl-3">
                  <li v-for="problem in ruleProblems" :key="problem">{{ problem }}</li>
                </ul>
              </div>
            </Message>

            <FormAlert :error="formError" />

            <form class="grid formgrid" novalidate @submit.prevent="save">
              <div class="field col-12 md:col-6">
                <label for="tu-trade">{{ t('Trade *') }}</label>
                <Select
                  v-if="editingId === null"
                  v-model="form.cts_trade_id"
                  input-id="tu-trade"
                  :options="tradeSelectOptions" :placeholder="tradeSelectOptions[0]?.label"
                  option-label="label"
                  option-value="value"
                />
                <InputText
                  v-else
                  id="tu-trade"
                  :model-value="`${editingUnit?.trade_name ?? ''} (${editingUnit?.duration_months ?? ''} months)`"
                  type="text"
                  disabled
                  fluid
                />
                <small v-if="editingId !== null">{{ t('The trade of a trade unit cannot be changed.') }}</small>
              </div>

              <div class="field col-12 md:col-6">
                <label for="tu-shift">{{ t('Institute shift *') }}</label>
                <Select
                  v-model="form.shift_id"
                  input-id="tu-shift"
                  :options="shiftSelectOptions" :placeholder="shiftSelectOptions[0]?.label"
                  option-label="label"
                  option-value="value"
                  :disabled="shifts.length === 0"
                />
              </div>

              <div class="field col-12 md:col-6">
                <label for="tu-sidh-shift">{{ t('SIDH shift number *') }}</label>
                <Select
                  v-model="form.sidh_shift_no"
                  input-id="tu-sidh-shift"
                  :options="sidhSelectOptions"
                  option-label="label"
                  option-value="value"
                />
                <small>
                  <template v-if="tradeDuration === 6">{{ t('Selected trade is 6 months.') }}</template>
                  <template v-else-if="tradeDuration !== null">{{ t('Selected trade is {n} months; shifts 6, 7 and 8 need a 6-month trade.', { n: tradeDuration ?? '' }) }}</template>
                </small>
              </div>

              <div class="field col-12 md:col-6">
                <label for="tu-unit-no">{{ t('Unit number *') }}</label>
                <InputText id="tu-unit-no" v-model="form.unit_no" type="number" min="1" max="40" step="1" required fluid />
                <small>{{ t('1 to 40') }}</small>
              </div>

              <div class="field col-12 md:col-6">
                <label for="tu-itsu-code">{{ t('ITSU code') }}</label>
                <InputText id="tu-itsu-code" v-model="form.itsu_code" type="text" maxlength="50" :placeholder="t('As on NCVT MIS')" fluid />
              </div>

              <div class="field col-12 md:col-6">
                <label for="tu-affiliation-body">{{ t('Affiliation body *') }}</label>
                <Select
                  v-model="form.affiliation_body"
                  input-id="tu-affiliation-body"
                  :options="affiliationBodyOptions"
                  option-label="label"
                  option-value="value"
                />
              </div>

              <div class="field col-12 md:col-6">
                <label for="tu-training-mode">{{ t('Training mode *') }}</label>
                <Select
                  v-model="form.training_mode"
                  input-id="tu-training-mode"
                  :options="trainingModeOptions"
                  option-label="label"
                  option-value="value"
                />
              </div>

              <div class="field col-12 md:col-6">
                <label for="tu-seats">{{ t('Sanctioned seats *') }}</label>
                <InputText id="tu-seats" v-model="form.sanctioned_seats" type="number" min="1" max="60" step="1" required fluid />
                <small>{{ t('1 to 60') }}</small>
              </div>

              <div class="field col-12">
                <label for="tu-order-ref">{{ t('Affiliation order reference') }}</label>
                <InputText id="tu-order-ref" v-model="form.affiliation_order_ref" type="text" maxlength="255" :placeholder="t('DGT / state order number')" fluid />
              </div>

              <div class="field col-12 md:col-6">
                <label for="tu-from">{{ t('Affiliated from') }}</label>
                <InputText id="tu-from" v-model="form.affiliated_from" type="date" fluid />
              </div>

              <div class="field col-12 md:col-6">
                <label for="tu-to">{{ t('Affiliated to') }}</label>
                <InputText id="tu-to" v-model="form.affiliated_to" type="date" fluid />
              </div>

              <div v-if="editingId !== null" class="field col-12 md:col-6">
                <label for="tu-status">{{ t('Status') }}</label>
                <Select
                  v-model="form.status"
                  input-id="tu-status"
                  :options="statusOptions"
                  option-label="label"
                  option-value="value"
                  :disabled="originalDeAffiliated"
                />
                <small v-if="originalDeAffiliated">
                  {{ t('This unit is de-affiliated and cannot be reactivated; record a new affiliation instead.') }}
                </small>
              </div>

              <div class="col-12 flex flex-wrap gap-2">
                <Button
                  type="submit"
                  :label="saving ? t('Saving…') : editingId === null ? t('Add trade unit') : t('Save changes')"
                  :disabled="saving || ruleProblems.length > 0 || shifts.length === 0"
                />
                <Button type="button" severity="secondary" :label="t('Cancel')" :disabled="saving" @click="closeForm" />
              </div>
            </form>
          </div>
        </template>
      </Card>

      <Card>
        <template #title>{{ t('Trade units') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <p v-if="loading && tradeUnits.length === 0" class="m-0">{{ t('Loading trade units…') }}</p>
            <p v-else-if="tradeUnits.length === 0" class="m-0">{{ t('No trade units added yet.') }}</p>
            <DataTable v-else :value="tradeUnits" paginator :rows="25" :always-show-paginator="false">
              <Column :header="t('Trade')">
                <template #body="{ data }">
                  <span class="font-semibold">{{ data.trade_name }}</span>
                  <div class="text-sm">{{ t(data.trade_type) }} · {{ t('{n} months', { n: data.duration_months }) }}</div>
                </template>
              </Column>
              <Column :header="t('Shift / SIDH')">
                <template #body="{ data }">
                  {{ data.shift_name }}
                  <div class="text-sm">{{ t('SIDH shift {n}', { n: data.sidh_shift_no }) }}</div>
                </template>
              </Column>
              <Column :header="t('Unit')">
                <template #body="{ data }">
                  {{ t('Unit {n}', { n: data.unit_no }) }}
                  <div v-if="data.itsu_code" class="text-sm"><code>{{ data.itsu_code }}</code></div>
                </template>
              </Column>
              <Column :header="t('Affiliation')">
                <template #body="{ data }">{{ data.affiliation_body }} · {{ data.training_mode }}</template>
              </Column>
              <Column :header="t('Seats')">
                <template #body="{ data }">{{ data.sanctioned_seats }}</template>
              </Column>
              <Column :header="t('Valid')">
                <template #body="{ data }">
                  {{ data.affiliated_from ?? '—' }}
                  <div class="text-sm">{{ t('to {date}', { date: data.affiliated_to ?? '—' }) }}</div>
                </template>
              </Column>
              <Column :header="t('Status')">
                <template #body="{ data }">
                  <Tag :value="t(data.status)" :severity="statusSeverity(data.status)" />
                </template>
              </Column>
              <Column v-if="canManage" :header="t('Actions')">
                <template #body="{ data }">
                  <Button size="small" severity="secondary" :label="t('Edit')" @click="openEdit(data)" />
                </template>
              </Column>
            </DataTable>
          </div>
        </template>
      </Card>
    </template>
  </section>
</template>
