<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Checkbox from 'primevue/checkbox';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Select from 'primevue/select';
import Tab from 'primevue/tab';
import TabList from 'primevue/tablist';
import Tabs from 'primevue/tabs';
import { api } from '../api';
import type {
  AcademicSession,
  ExamCycle,
  Intake,
  IntakeDateHistoryRow,
  MasterCycleBody,
  MasterIntakeBody,
  MasterIntakeUpdateBody,
  MasterSessionBody,
  MasterSubjectBody,
  MasterTradeBody,
  ManagedPlan,
  NormativeCapBody,
  NormativeCapUpdateBody,
  NormativeFeeCap,
  PlanBody,
  PlanFeatureInput,
  PlanSummary,
  PlanUpdateBody,
  State,
  Trade,
  TradeSubject,
} from '../api/types';
import CalendarEventsPanel from '../components/CalendarEventsPanel.vue';
import FormAlert from '../components/FormAlert.vue';
import MasterForm from '../components/MasterForm.vue';
import ReservationRulesPanel from '../components/ReservationRulesPanel.vue';
import StateRulesPanel from '../components/StateRulesPanel.vue';
import { t } from '../i18n';
import { useAuthStore } from '../stores/auth';
import { formatDate } from '../format';
import {
  CYCLE_DEFAULTS,
  CYCLE_FIELDS,
  INTAKE_DEFAULTS,
  NORMATIVE_DEFAULTS,
  PLAN_DEFAULTS,
  PLAN_FIELDS,
  SESSION_FIELDS,
  TRADE_DEFAULTS,
  TRADE_FIELDS,
  emptyValues,
  intakeFields,
  normativeFields,
  subjectFields,
  type MasterField,
} from './masterFields';

const auth = useAuthStore();

type Tab = 'plans' | 'trades' | 'sessions' | 'exam-cycles' | 'normative-fees' | 'states' | 'reservation' | 'calendar';
type EditorKind = 'plans' | 'trades' | 'subjects' | 'sessions' | 'exam-cycles' | 'intakes' | 'normative-fees';
const TABS: { key: Tab; label: string }[] = [
  { key: 'plans', label: 'Plans' },
  { key: 'trades', label: 'Trades and subjects' },
  { key: 'sessions', label: 'Sessions and intakes' },
  { key: 'exam-cycles', label: 'Exam cycles' },
  { key: 'normative-fees', label: 'Normative fee caps' },
  { key: 'states', label: 'States' },
  { key: 'reservation', label: 'Reservation' },
  { key: 'calendar', label: 'Calendar' },
];

const isPlatform = computed(() => auth.user?.userType === 'PLATFORM');

const tab = ref<Tab>('plans');
const loading = ref(false);
const error = ref<unknown>(null);
const success = ref('');

const plans = ref<PlanSummary[]>([]);
const managedPlans = ref<ManagedPlan[]>([]);
const plansManaged = ref(false);
const plansManageLoading = ref(false);
const trades = ref<Trade[]>([]);
const sessions = ref<AcademicSession[]>([]);
const intakes = ref<Intake[]>([]);
const examCycles = ref<ExamCycle[]>([]);
const cyclesLoaded = ref(false);
const caps = ref<NormativeFeeCap[]>([]);
const capsLoaded = ref(false);
const states = ref<State[]>([]);
const statesLoaded = ref(false);

const intakeHistoryFor = ref<Intake | null>(null);
const intakeHistory = ref<IntakeDateHistoryRow[]>([]);
const intakeHistoryLoading = ref(false);

const yearlyCapId = ref('');
const yearlyFeeYear = ref('');
const yearlyAnnualFee = ref('');
const yearlyReference = ref('');
const yearlyError = ref<unknown>(null);
const yearlySaving = ref(false);

const selectedTrade = ref<Trade | null>(null);
const subjects = ref<TradeSubject[]>([]);
const subjectsLoading = ref(false);

const editor = ref<{ kind: EditorKind; id: number | null } | null>(null);
/** Keys present on the row that opened the editor, so hidden fields are not cleared on PATCH. */
const editorOriginalKeys = ref<Set<string>>(new Set());
const values = ref<Record<string, string>>({});
const planFeatures = ref<{ feature_code: string; limit_value: string; is_enabled: boolean }[]>([]);
const formError = ref<unknown>(null);
const saving = ref(false);

function formatLimit(value: number | null): string {
  return value === null ? '∞' : String(value);
}

function stateName(id: number | null): string {
  if (id === null) return t('National (DGT)');
  return states.value.find((s) => s.id === id)?.name ?? String(id);
}

function formatRange(from: string | null, to: string | null): string {
  if (!from && !to) return '—';
  if (!to) return formatDate(from);
  return `${formatDate(from)} → ${formatDate(to)}`;
}

async function loadBase(): Promise<void> {
  error.value = null;
  loading.value = true;
  try {
    const [planList, tradeList, sessionList, intakeList] = await Promise.all([
      api.listPlans(),
      api.listTrades(),
      api.listAcademicSessions(),
      api.listIntakes(),
    ]);
    plans.value = planList.plans;
    trades.value = tradeList.trades;
    sessions.value = sessionList.sessions;
    intakes.value = intakeList.intakes;
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

async function loadManagedPlans(): Promise<void> {
  plansManageLoading.value = true;
  try {
    managedPlans.value = (await api.listManagedPlans()).plans;
    plansManaged.value = true;
  } catch (err) {
    error.value = err;
  } finally {
    plansManageLoading.value = false;
  }
}

async function startPlanCreate(): Promise<void> {
  if (!plansManaged.value) await loadManagedPlans();
  openCreate('plans', PLAN_DEFAULTS);
}

async function loadExamCycles(): Promise<void> {
  if (cyclesLoaded.value) return;
  try {
    examCycles.value = (await api.listExamCycles()).examCycles;
    cyclesLoaded.value = true;
  } catch (err) {
    error.value = err;
  }
}

async function loadNormativeCaps(): Promise<void> {
  if (capsLoaded.value && statesLoaded.value) return;
  try {
    const [capList, stateList] = await Promise.all([
      capsLoaded.value ? Promise.resolve({ caps: caps.value }) : api.listPlatformNormativeFees(),
      statesLoaded.value ? Promise.resolve({ states: states.value }) : api.listStates(),
    ]);
    caps.value = capList.caps;
    states.value = stateList.states;
    capsLoaded.value = true;
    statesLoaded.value = true;
  } catch (err) {
    error.value = err;
  }
}

async function selectTab(next: Tab): Promise<void> {
  tab.value = next;
  if (next === 'exam-cycles') await loadExamCycles();
  if (next === 'normative-fees') await loadNormativeCaps();
}

function onTabChange(value: string | number): void {
  void selectTab(value as Tab);
}

async function showSubjects(trade: Trade): Promise<void> {
  selectedTrade.value = trade;
  subjects.value = [];
  subjectsLoading.value = true;
  try {
    subjects.value = (await api.listTradeSubjects(trade.id)).subjects;
  } catch (err) {
    error.value = err;
  } finally {
    subjectsLoading.value = false;
  }
}

// ---- Edit forms -------------------------------------------------------------

function fieldsFor(kind: EditorKind): MasterField[] {
  if (kind === 'plans') return PLAN_FIELDS;
  if (kind === 'trades') return TRADE_FIELDS;
  if (kind === 'sessions') return SESSION_FIELDS;
  if (kind === 'exam-cycles') return CYCLE_FIELDS;
  if (kind === 'intakes') return intakeFields(sessions.value);
  if (kind === 'normative-fees') return normativeFields(states.value);
  return subjectFields(trades.value);
}

const formFields = computed<MasterField[]>(() => (editor.value ? fieldsFor(editor.value.kind) : []));

const formTitle = computed(() => {
  const current = editor.value;
  if (!current) return '';
  const editing = current.id !== null;
  if (current.kind === 'plans') return editing ? 'Edit plan' : 'Add plan';
  if (current.kind === 'trades') return editing ? 'Edit trade' : 'Add trade';
  if (current.kind === 'subjects') return editing ? 'Edit subject' : 'Add subject';
  if (current.kind === 'sessions') return editing ? 'Edit academic session' : 'Add academic session';
  if (current.kind === 'intakes') return editing ? 'Edit intake' : 'Add intake';
  if (current.kind === 'normative-fees') return editing ? 'Edit normative fee cap' : 'Add normative fee cap';
  return editing ? 'Edit exam cycle' : 'Add exam cycle';
});

function openCreate(kind: EditorKind, defaults: Record<string, string> = {}): void {
  editor.value = { kind, id: null };
  editorOriginalKeys.value = new Set();
  planFeatures.value = [];
  values.value = { ...emptyValues(fieldsFor(kind)), ...defaults };
  formError.value = null;
  success.value = '';
}

function openEdit(kind: EditorKind, id: number, row: object): void {
  editor.value = { kind, id };
  const next = emptyValues(fieldsFor(kind));
  const record = row as Record<string, unknown>;
  editorOriginalKeys.value = new Set(Object.keys(record));
  for (const field of fieldsFor(kind)) {
    const raw = record[field.key];
    next[field.key] = raw === null || raw === undefined ? (field.type === 'checkbox' ? '0' : '') : String(raw);
  }
  planFeatures.value = kind === 'plans' ? featuresOf(record) : [];
  values.value = next;
  formError.value = null;
  success.value = '';
}

function featuresOf(record: Record<string, unknown>): { feature_code: string; limit_value: string; is_enabled: boolean }[] {
  const raw = record.features;
  if (!Array.isArray(raw)) return [];
  return (raw as { feature_code: string; is_enabled: number; limit_value: number | null }[]).map((f) => ({
    feature_code: f.feature_code,
    limit_value: f.limit_value === null || f.limit_value === undefined ? '' : String(f.limit_value),
    is_enabled: Boolean(f.is_enabled),
  }));
}

function addPlanFeature(): void {
  planFeatures.value.push({ feature_code: '', limit_value: '', is_enabled: true });
}

function removePlanFeature(index: number): void {
  planFeatures.value.splice(index, 1);
}

function closeEditor(): void {
  editor.value = null;
  editorOriginalKeys.value = new Set();
  planFeatures.value = [];
  values.value = {};
  formError.value = null;
}

/** Number inputs give a number through v-model, so read every value as text. */
function text(key: string): string {
  return String(values.value[key] ?? '').trim();
}

function rawOrNull(key: string): string | null {
  return text(key) === '' ? null : text(key);
}

function numberOrNull(key: string): number | null {
  return text(key) === '' ? null : Number(text(key));
}

function numberValue(key: string): number {
  return Number(text(key));
}

function flag(key: string): boolean {
  return values.value[key] === '1';
}

function tradePayload(): MasterTradeBody {
  return {
    dgt_trade_code: text('dgt_trade_code'),
    name: text('name'),
    name_hi: rawOrNull('name_hi'),
    sector: rawOrNull('sector'),
    trade_type: text('trade_type') as MasterTradeBody['trade_type'],
    duration_months: numberValue('duration_months') as MasterTradeBody['duration_months'],
    min_qualification: text('min_qualification') as MasterTradeBody['min_qualification'],
    tenth_subject_rule: text('tenth_subject_rule') as MasterTradeBody['tenth_subject_rule'],
    min_age_years: numberValue('min_age_years'),
    nsqf_level: numberOrNull('nsqf_level'),
    seats_per_unit: numberValue('seats_per_unit'),
    curriculum_version: rawOrNull('curriculum_version'),
  };
}

function subjectPayload(): MasterSubjectBody {
  return {
    cts_trade_id: numberValue('cts_trade_id'),
    course_year: numberValue('course_year') as 1 | 2,
    subject_code: text('subject_code'),
    name: text('name'),
    assessment_type: text('assessment_type') as MasterSubjectBody['assessment_type'],
    max_marks: numberValue('max_marks'),
    pass_marks: numberValue('pass_marks'),
  };
}

function sessionPayload(): MasterSessionBody {
  return {
    session_year: numberValue('session_year'),
    session_code: text('session_code'),
    label: text('label'),
  };
}

function cyclePayload(): MasterCycleBody {
  return {
    code: text('code'),
    name: text('name'),
    cycle_type: text('cycle_type') as MasterCycleBody['cycle_type'],
    training_pattern: text('training_pattern') as MasterCycleBody['training_pattern'],
    eligibility_entry_start: text('eligibility_entry_start'),
    eligibility_entry_end: text('eligibility_entry_end'),
    exam_start_date: rawOrNull('exam_start_date'),
    exam_end_date: rawOrNull('exam_end_date'),
    min_attendance_pct: numberValue('min_attendance_pct'),
    min_makeup_attendance_pct: numberOrNull('min_makeup_attendance_pct'),
    min_fa_pct: numberValue('min_fa_pct'),
    fa_max_marks: numberOrNull('fa_max_marks'),
    cbt_fee_required: flag('cbt_fee_required'),
    cbt_fee_per_trainee: numberOrNull('cbt_fee_per_trainee'),
    practical_fee_required: flag('practical_fee_required'),
    source_order_reference: text('source_order_reference'),
  };
}

function planPayload(): PlanBody {
  const currency = text('currency');
  const status = text('status');
  const features: PlanFeatureInput[] = planFeatures.value
    .filter((f) => f.feature_code.trim() !== '')
    .map((f) => ({
      feature_code: f.feature_code.trim(),
      is_enabled: f.is_enabled,
      limit_value: f.limit_value.trim() === '' ? null : Number(f.limit_value),
    }));
  const body: PlanBody = {
    code: text('code').toUpperCase(),
    name: text('name'),
    billing_cycle: text('billing_cycle') as PlanBody['billing_cycle'],
    price: numberValue('price'),
    currency: currency ? currency.toUpperCase() : undefined,
    max_institutes: numberOrNull('max_institutes'),
    max_students: numberOrNull('max_students'),
    max_users: numberOrNull('max_users'),
    trial_days: text('trial_days') === '' ? 0 : numberValue('trial_days'),
    is_public: flag('is_public'),
    features,
  };
  if (status) body.status = status as PlanBody['status'];
  return body;
}

function intakePayload(): MasterIntakeBody {
  const body: MasterIntakeBody = {
    academic_session_id: numberValue('academic_session_id'),
    training_pattern: text('training_pattern') as MasterIntakeBody['training_pattern'],
    admission_start_date: rawOrNull('admission_start_date'),
    admission_end_date: text('admission_end_date'),
    training_start_date: text('training_start_date'),
    training_period_end_date: text('training_period_end_date'),
    expected_exam_period: rawOrNull('expected_exam_period'),
    age_cutoff_date: rawOrNull('age_cutoff_date'),
    verification_start_date: rawOrNull('verification_start_date'),
    prn_cutoff_date: rawOrNull('prn_cutoff_date'),
    no_transfer_from: rawOrNull('no_transfer_from'),
    source_order_reference: text('source_order_reference'),
  };
  const status = text('status');
  if (status) body.status = status as MasterIntakeBody['status'];
  return body;
}

function normativePayload(): NormativeCapBody {
  return {
    state_id: numberOrNull('state_id'),
    trade_type: text('trade_type') as NormativeCapBody['trade_type'],
    base_annual_fee: numberValue('base_annual_fee'),
    escalation_pct: text('escalation_pct') === '' ? 0 : numberValue('escalation_pct'),
    escalation_start_year: numberOrNull('escalation_start_year'),
    escalation_method: (text('escalation_method') || 'NOT_SPECIFIED') as NormativeCapBody['escalation_method'],
    effective_from: text('effective_from'),
    effective_to: rawOrNull('effective_to'),
    review_due_year: numberOrNull('review_due_year'),
    source_order_reference: text('source_order_reference'),
  };
}

async function refreshList(kind: EditorKind): Promise<void> {
  if (kind === 'plans') {
    await loadBase();
    await loadManagedPlans();
    return;
  }
  if (kind === 'exam-cycles') {
    cyclesLoaded.value = false;
    await loadExamCycles();
    return;
  }
  if (kind === 'normative-fees') {
    capsLoaded.value = false;
    await loadNormativeCaps();
    return;
  }
  await loadBase();
  if (kind === 'subjects' && selectedTrade.value) await showSubjects(selectedTrade.value);
  if (kind === 'intakes' && intakeHistoryFor.value) await showIntakeHistory(intakeHistoryFor.value);
}

async function showIntakeHistory(intake: Intake): Promise<void> {
  intakeHistoryFor.value = intake;
  intakeHistoryLoading.value = true;
  try {
    intakeHistory.value = (await api.listIntakeHistory(intake.id)).history;
  } catch (err) {
    error.value = err;
  } finally {
    intakeHistoryLoading.value = false;
  }
}

async function saveYearly(): Promise<void> {
  yearlyError.value = null;
  if (!yearlyCapId.value || !yearlyFeeYear.value.trim() || !yearlyAnnualFee.value.trim() || !yearlyReference.value.trim()) {
    yearlyError.value = new Error(t('Choose a cap and enter the fee year, annual fee and reference.'));
    return;
  }
  yearlySaving.value = true;
  try {
    await api.setNormativeYearly(Number(yearlyCapId.value), Number(yearlyFeeYear.value), {
      fee_year: Number(yearlyFeeYear.value),
      annual_fee: Number(yearlyAnnualFee.value),
      confirmation_reference: yearlyReference.value.trim(),
    });
    success.value = t('Yearly fee saved.');
    yearlyFeeYear.value = '';
    yearlyAnnualFee.value = '';
    yearlyReference.value = '';
    capsLoaded.value = false;
    await loadNormativeCaps();
  } catch (err) {
    yearlyError.value = err;
  } finally {
    yearlySaving.value = false;
  }
}

async function submit(): Promise<void> {
  const current = editor.value;
  if (!current) return;
  formError.value = null;
  const missing = formFields.value.find((field) => field.required && text(field.key) === '');
  if (missing) {
    formError.value = new Error(t('Enter {field}.', { field: t(missing.label) }));
    return;
  }
  saving.value = true;
  try {
    if (current.kind === 'plans') {
      const payload = planPayload();
      if (current.id === null) {
        await api.createPlan(payload);
      } else {
        const { code: _code, ...changes } = payload;
        await api.updatePlan(current.id, changes as PlanUpdateBody);
      }
    } else if (current.kind === 'trades') {
      if (current.id === null) await api.createTrade(tradePayload());
      else await api.updateTrade(current.id, tradePayload());
    } else if (current.kind === 'sessions') {
      if (current.id === null) await api.createAcademicSession(sessionPayload());
      else await api.updateAcademicSession(current.id, sessionPayload());
    } else if (current.kind === 'exam-cycles') {
      if (current.id === null) await api.createExamCycle(cyclePayload());
      else await api.updateExamCycle(current.id, cyclePayload());
    } else if (current.kind === 'intakes') {
      const payload = intakePayload();
      if (current.id === null) {
        await api.createIntake(payload);
      } else {
        const changes: MasterIntakeUpdateBody = { ...payload };
        for (const key of ['expected_exam_period', 'verification_start_date'] as const) {
          if (!editorOriginalKeys.value.has(key) && !changes[key]) delete changes[key];
        }
        const reason = text('change_reason');
        if (reason) changes.change_reason = reason;
        await api.updateIntake(current.id, changes);
      }
    } else if (current.kind === 'normative-fees') {
      const payload = normativePayload();
      if (current.id === null) await api.createNormativeCap(payload);
      else await api.updateNormativeCap(current.id, payload as NormativeCapUpdateBody);
    } else {
      const { cts_trade_id: tradeId, ...rest } = subjectPayload();
      if (current.id === null) await api.createTradeSubject({ cts_trade_id: tradeId, ...rest });
      else await api.updateTradeSubject(current.id, rest);
    }
    success.value = t('Saved.');
    closeEditor();
    await refreshList(current.kind);
  } catch (err) {
    formError.value = err;
  } finally {
    saving.value = false;
  }
}

onMounted(() => {
  if (isPlatform.value) void loadBase();
});
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('Platform masters') }}</h1>
        <p class="m-0 mt-1">
          {{ t('Global lists that every organization uses: plans, trades and subjects, sessions and intakes, exam cycles.') }}
        </p>
      </div>
    </div>

    <Card v-if="!isPlatform">
      <template #content>
        <p class="m-0">{{ t('Only platform administrators can see this page.') }}</p>
      </template>
    </Card>

    <template v-else>
      <FormAlert :error="error" />
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>

      <div data-testid="master-tabs">
        <Tabs :value="tab" @update:value="onTabChange">
          <TabList :aria-label="t('Masters')">
            <Tab v-for="item in TABS" :key="item.key" :value="item.key" :data-testid="`tab-${item.key}`">
              {{ t(item.label) }}
            </Tab>
          </TabList>
        </Tabs>
      </div>

      <MasterForm
        v-if="editor"
        v-model="values"
        :title="formTitle"
        :fields="formFields"
        :saving="saving"
        :error="formError"
        @submit="submit"
        @cancel="closeEditor"
      />

      <Card v-if="editor && editor.kind === 'plans'" data-testid="plan-features">
        <template #title>{{ t('Plan features') }}</template>
        <template #content>
          <div class="flex flex-column gap-2">
            <p class="m-0 text-sm">{{ t('To keep a module read-only in this plan, add its code (FEES, TRAINING, EXAM or COMPLIANCE) and switch it off.') }}</p>
            <p v-if="planFeatures.length === 0" class="m-0 text-sm">{{ t('No plan features yet.') }}</p>
            <div v-for="(feature, index) in planFeatures" :key="index" class="grid formgrid">
              <div class="field col-12 md:col-5">
                <label :for="`pf-code-${index}`" class="text-sm">{{ t('Feature code') }}</label>
                <InputText :id="`pf-code-${index}`" v-model="feature.feature_code" maxlength="60" fluid />
              </div>
              <div class="field col-12 md:col-3">
                <label :for="`pf-limit-${index}`" class="text-sm">{{ t('Limit value') }}</label>
                <InputText :id="`pf-limit-${index}`" v-model="feature.limit_value" type="number" min="0" fluid />
              </div>
              <div class="field col-12 md:col-2 flex align-items-center gap-2">
                <Checkbox v-model="feature.is_enabled" :input-id="`pf-enabled-${index}`" binary />
                <label :for="`pf-enabled-${index}`">{{ t('Enabled') }}</label>
              </div>
              <div class="field col-12 md:col-2 flex align-items-end">
                <Button type="button" size="small" severity="danger" :label="t('Remove')" @click="removePlanFeature(index)" />
              </div>
            </div>
            <div>
              <Button
                type="button"
                size="small"
                severity="secondary"
                data-testid="add-plan-feature"
                :label="t('Add feature')"
                @click="addPlanFeature"
              />
            </div>
          </div>
        </template>
      </Card>

      <Card v-if="loading && plans.length === 0">
        <template #content>
          <p class="m-0">{{ t('Loading…') }}</p>
        </template>
      </Card>

      <Card v-else-if="tab === 'plans'">
        <template #title>
          <div class="flex flex-wrap align-items-center justify-content-between gap-2">
            <span>{{ t('Plans') }}</span>
            <div class="flex flex-wrap gap-2">
              <Button
                v-if="!plansManaged"
                size="small"
                severity="secondary"
                data-testid="load-managed-plans"
                :label="plansManageLoading ? t('Loading…') : t('Manage plans')"
                :disabled="plansManageLoading"
                @click="loadManagedPlans"
              />
              <Button size="small" data-testid="add-plan" :label="t('Add plan')" @click="startPlanCreate" />
            </div>
          </div>
        </template>
        <template #content>
          <DataTable :value="plansManaged ? managedPlans : plans" data-testid="master-plans">
            <Column :header="t('Code')">
              <template #body="{ data }"><code>{{ data.code }}</code></template>
            </Column>
            <Column :header="t('Name')">
              <template #body="{ data }">{{ data.name }}</template>
            </Column>
            <Column :header="t('Billing cycle')">
              <template #body="{ data }">{{ t(data.billing_cycle) }}</template>
            </Column>
            <Column :header="t('Price')">
              <template #body="{ data }">{{ data.currency }} {{ data.price }}</template>
            </Column>
            <Column :header="t('Institutes')">
              <template #body="{ data }">{{ formatLimit(data.max_institutes) }}</template>
            </Column>
            <Column :header="t('Students')">
              <template #body="{ data }">{{ formatLimit(data.max_students) }}</template>
            </Column>
            <Column :header="t('Users')">
              <template #body="{ data }">{{ formatLimit(data.max_users) }}</template>
            </Column>
            <Column :header="t('Trial days')">
              <template #body="{ data }">{{ data.trial_days }}</template>
            </Column>
            <Column v-if="plansManaged" :header="t('Status')">
              <template #body="{ data }">{{ t(data.status) }}</template>
            </Column>
            <Column v-if="plansManaged">
              <template #body="{ data }">
                <Button
                  size="small"
                  severity="secondary"
                  :data-testid="`edit-plan-${data.id}`"
                  :label="t('Edit')"
                  @click="openEdit('plans', data.id, data)"
                />
              </template>
            </Column>
          </DataTable>
        </template>
      </Card>

      <template v-else-if="tab === 'trades'">
        <Card>
          <template #title>
            <div class="flex flex-wrap align-items-center justify-content-between gap-2">
              <span>{{ t('Trades') }}</span>
              <Button
                size="small"
                data-testid="add-trade"
                :label="t('Add trade')"
                @click="openCreate('trades', TRADE_DEFAULTS)"
              />
            </div>
          </template>
          <template #content>
            <DataTable :value="trades" paginator :rows="15" :always-show-paginator="false" data-testid="master-trades">
              <Column :header="t('Code')">
                <template #body="{ data }"><code>{{ data.dgt_trade_code }}</code></template>
              </Column>
              <Column :header="t('Name')">
                <template #body="{ data }">{{ data.name }}</template>
              </Column>
              <Column :header="t('Type')">
                <template #body="{ data }">{{ t(data.trade_type) }}</template>
              </Column>
              <Column :header="t('Duration (months)')">
                <template #body="{ data }">{{ data.duration_months }}</template>
              </Column>
              <Column :header="t('Seats per unit')">
                <template #body="{ data }">{{ data.seats_per_unit }}</template>
              </Column>
              <Column :header="t('NSQF level')">
                <template #body="{ data }">{{ data.nsqf_level ?? '—' }}</template>
              </Column>
              <Column>
                <template #body="{ data }">
                  <div class="flex flex-wrap gap-2">
                    <Button size="small" severity="secondary" :label="t('View subjects')" @click="showSubjects(data)" />
                    <Button
                      size="small"
                      severity="secondary"
                      :data-testid="`edit-trade-${data.id}`"
                      :label="t('Edit')"
                      @click="openEdit('trades', data.id, data)"
                    />
                  </div>
                </template>
              </Column>
            </DataTable>
          </template>
        </Card>

        <Card v-if="selectedTrade">
          <template #title>
            <div class="flex flex-wrap align-items-center justify-content-between gap-2">
              <span>{{ t('Subjects of {trade}', { trade: selectedTrade.name }) }}</span>
              <Button
                size="small"
                data-testid="add-subject"
                :label="t('Add subject')"
                @click="openCreate('subjects', { cts_trade_id: String(selectedTrade.id) })"
              />
            </div>
          </template>
          <template #content>
            <p v-if="subjectsLoading" class="m-0">{{ t('Loading…') }}</p>
            <p v-else-if="subjects.length === 0" class="m-0">{{ t('No subjects for this trade yet.') }}</p>
            <DataTable v-else :value="subjects" data-testid="master-subjects">
              <Column :header="t('Year')">
                <template #body="{ data }">{{ data.course_year }}</template>
              </Column>
              <Column :header="t('Code')">
                <template #body="{ data }"><code>{{ data.subject_code }}</code></template>
              </Column>
              <Column :header="t('Name')">
                <template #body="{ data }">{{ data.name }}</template>
              </Column>
              <Column :header="t('Assessment type')">
                <template #body="{ data }">{{ data.assessment_type }}</template>
              </Column>
              <Column :header="t('Marks')">
                <template #body="{ data }">{{ data.pass_marks }} / {{ data.max_marks }}</template>
              </Column>
              <Column :header="t('Status')">
                <template #body="{ data }">{{ t(data.status) }}</template>
              </Column>
              <Column>
                <template #body="{ data }">
                  <Button
                    size="small"
                    severity="secondary"
                    :data-testid="`edit-subject-${data.id}`"
                    :label="t('Edit')"
                    @click="openEdit('subjects', data.id, data)"
                  />
                </template>
              </Column>
            </DataTable>
          </template>
        </Card>
      </template>

      <template v-else-if="tab === 'sessions'">
        <Card>
          <template #title>
            <div class="flex flex-wrap align-items-center justify-content-between gap-2">
              <span>{{ t('Academic sessions') }}</span>
              <Button size="small" data-testid="add-session" :label="t('Add academic session')" @click="openCreate('sessions')" />
            </div>
          </template>
          <template #content>
            <DataTable :value="sessions" data-testid="master-sessions">
              <Column :header="t('Year')">
                <template #body="{ data }">{{ data.session_year }}</template>
              </Column>
              <Column :header="t('Code')">
                <template #body="{ data }"><code>{{ data.session_code }}</code></template>
              </Column>
              <Column :header="t('Name')">
                <template #body="{ data }">{{ data.label }}</template>
              </Column>
              <Column>
                <template #body="{ data }">
                  <Button
                    size="small"
                    severity="secondary"
                    :data-testid="`edit-session-${data.id}`"
                    :label="t('Edit')"
                    @click="openEdit('sessions', data.id, data)"
                  />
                </template>
              </Column>
            </DataTable>
          </template>
        </Card>

        <Card>
          <template #title>
            <div class="flex flex-wrap align-items-center justify-content-between gap-2">
              <span>{{ t('Intakes') }}</span>
              <Button
                size="small"
                data-testid="add-intake"
                :label="t('Add intake')"
                @click="openCreate('intakes', INTAKE_DEFAULTS)"
              />
            </div>
          </template>
          <template #content>
            <p v-if="intakes.length === 0" class="m-0">{{ t('No intakes yet.') }}</p>
            <DataTable v-else :value="intakes" data-testid="master-intakes">
              <Column :header="t('Session')">
                <template #body="{ data }">{{ data.session_label }}</template>
              </Column>
              <Column :header="t('Pattern')">
                <template #body="{ data }">{{ data.training_pattern }}</template>
              </Column>
              <Column :header="t('Admission window')">
                <template #body="{ data }">{{ formatRange(data.admission_start_date, data.admission_end_date) }}</template>
              </Column>
              <Column :header="t('Training start')">
                <template #body="{ data }">{{ formatDate(data.training_start_date) }}</template>
              </Column>
              <Column :header="t('PRN cut-off')">
                <template #body="{ data }">{{ formatDate(data.prn_cutoff_date) }}</template>
              </Column>
              <Column :header="t('Status')">
                <template #body="{ data }">{{ t(data.status) }}</template>
              </Column>
              <Column>
                <template #body="{ data }">
                  <div class="flex flex-wrap gap-2">
                    <Button
                      size="small"
                      severity="secondary"
                      :data-testid="`edit-intake-${data.id}`"
                      :label="t('Edit')"
                      @click="openEdit('intakes', data.id, data)"
                    />
                    <Button
                      size="small"
                      severity="secondary"
                      :data-testid="`history-intake-${data.id}`"
                      :label="t('Date history')"
                      @click="showIntakeHistory(data)"
                    />
                  </div>
                </template>
              </Column>
            </DataTable>
          </template>
        </Card>

        <Card v-if="intakeHistoryFor" data-testid="intake-history">
          <template #title>{{ t('Date changes of intake {id}', { id: intakeHistoryFor.id }) }}</template>
          <template #content>
            <p v-if="intakeHistoryLoading" class="m-0">{{ t('Loading…') }}</p>
            <p v-else-if="intakeHistory.length === 0" class="m-0">{{ t('No date changes recorded.') }}</p>
            <DataTable v-else :value="intakeHistory">
              <Column :header="t('Field')"><template #body="{ data }">{{ data.field_name }}</template></Column>
              <Column :header="t('Old value')"><template #body="{ data }">{{ data.old_value ?? '—' }}</template></Column>
              <Column :header="t('New value')"><template #body="{ data }">{{ data.new_value ?? '—' }}</template></Column>
              <Column :header="t('Change reason')"><template #body="{ data }">{{ data.change_reason ?? '—' }}</template></Column>
              <Column :header="t('Changed at')"><template #body="{ data }">{{ formatDate(data.changed_at) }}</template></Column>
            </DataTable>
          </template>
        </Card>
      </template>

      <Card v-else-if="tab === 'exam-cycles'">
        <template #title>
          <div class="flex flex-wrap align-items-center justify-content-between gap-2">
            <span>{{ t('Exam cycles') }}</span>
            <Button
              size="small"
              data-testid="add-cycle"
              :label="t('Add exam cycle')"
              @click="openCreate('exam-cycles', CYCLE_DEFAULTS)"
            />
          </div>
        </template>
        <template #content>
          <p v-if="examCycles.length === 0" class="m-0">{{ t('No exam cycles yet.') }}</p>
          <DataTable v-else :value="examCycles" data-testid="master-exam-cycles">
            <Column :header="t('Code')">
              <template #body="{ data }"><code>{{ data.code }}</code></template>
            </Column>
            <Column :header="t('Name')">
              <template #body="{ data }">{{ data.name }}</template>
            </Column>
            <Column :header="t('Type')">
              <template #body="{ data }">{{ data.cycle_type }}</template>
            </Column>
            <Column :header="t('Entry window')">
              <template #body="{ data }">{{ formatRange(data.eligibility_entry_start, data.eligibility_entry_end) }}</template>
            </Column>
            <Column :header="t('Exam dates')">
              <template #body="{ data }">{{ formatRange(data.exam_start_date, data.exam_end_date) }}</template>
            </Column>
            <Column :header="t('Min attendance')">
              <template #body="{ data }">{{ data.min_attendance_pct }}%</template>
            </Column>
            <Column :header="t('Min FA')">
              <template #body="{ data }">{{ data.min_fa_pct }}%</template>
            </Column>
            <Column :header="t('CBT fee')">
              <template #body="{ data }">{{ data.cbt_fee_per_trainee ?? '—' }}</template>
            </Column>
            <Column>
              <template #body="{ data }">
                <Button
                  size="small"
                  severity="secondary"
                  :data-testid="`edit-cycle-${data.id}`"
                  :label="t('Edit')"
                  @click="openEdit('exam-cycles', data.id, data)"
                />
              </template>
            </Column>
          </DataTable>
        </template>
      </Card>

      <StateRulesPanel v-else-if="tab === 'states'" />
      <ReservationRulesPanel v-else-if="tab === 'reservation'" />
      <CalendarEventsPanel v-else-if="tab === 'calendar'" />

      <template v-else>
        <Card>
          <template #title>
            <div class="flex flex-wrap align-items-center justify-content-between gap-2">
              <span>{{ t('Normative fee caps') }}</span>
              <Button
                size="small"
                data-testid="add-normative-cap"
                :label="t('Add normative fee cap')"
                @click="openCreate('normative-fees', NORMATIVE_DEFAULTS)"
              />
            </div>
          </template>
          <template #content>
            <p v-if="caps.length === 0" class="m-0">{{ t('No normative fee caps found.') }}</p>
            <DataTable v-else :value="caps" data-testid="master-normative-fees">
              <Column :header="t('Trade type')"><template #body="{ data }">{{ t(data.trade_type) }}</template></Column>
              <Column :header="t('State')"><template #body="{ data }">{{ stateName(data.state_id) }}</template></Column>
              <Column :header="t('Base annual fee')"><template #body="{ data }">{{ data.base_annual_fee }}</template></Column>
              <Column :header="t('Escalation')">
                <template #body="{ data }">
                  {{ data.escalation_pct }}% {{ t(data.escalation_method) }}
                  <span v-if="data.escalation_start_year" class="text-sm"> ({{ t('from {year}', { year: data.escalation_start_year }) }})</span>
                </template>
              </Column>
              <Column :header="t('Effective')">
                <template #body="{ data }">{{ formatRange(data.effective_from, data.effective_to) }}</template>
              </Column>
              <Column :header="t('Yearly fee')">
                <template #body="{ data }">
                  <div v-for="y in data.yearly" :key="y.fee_year" class="text-sm">Y{{ y.fee_year }}: {{ y.annual_fee }}</div>
                  <span v-if="data.yearly.length === 0">—</span>
                </template>
              </Column>
              <Column :header="t('Source order')"><template #body="{ data }">{{ data.source_order_reference }}</template></Column>
              <Column>
                <template #body="{ data }">
                  <Button
                    size="small"
                    severity="secondary"
                    :data-testid="`edit-cap-${data.id}`"
                    :label="t('Edit')"
                    @click="openEdit('normative-fees', data.id, data)"
                  />
                </template>
              </Column>
            </DataTable>
          </template>
        </Card>

        <Card>
          <template #title>{{ t('Confirmed yearly fee') }}</template>
          <template #content>
            <div class="flex flex-column gap-3">
              <FormAlert :error="yearlyError" />
              <form class="grid formgrid" novalidate data-testid="normative-yearly-form" @submit.prevent="saveYearly">
                <div class="field col-12 md:col-4">
                  <label for="ny-cap">{{ t('Fee cap *') }}</label>
                  <Select
                    v-model="yearlyCapId"
                    input-id="ny-cap"
                    :options="caps.map((cap) => ({ value: String(cap.id), label: `${t(cap.trade_type)} — ${stateName(cap.state_id)} (${formatDate(cap.effective_from)})` }))"
                    option-label="label"
                    option-value="value"
                    :placeholder="t('Select fee cap')"
                  />
                </div>
                <div class="field col-12 md:col-2">
                  <label for="ny-year">{{ t('Fee year *') }}</label>
                  <InputText id="ny-year" v-model="yearlyFeeYear" type="number" min="2000" max="2100" fluid />
                </div>
                <div class="field col-12 md:col-2">
                  <label for="ny-amount">{{ t('Annual fee *') }}</label>
                  <InputText id="ny-amount" v-model="yearlyAnnualFee" type="number" min="0" step="0.01" fluid />
                </div>
                <div class="field col-12 md:col-4">
                  <label for="ny-ref">{{ t('Confirmation reference *') }}</label>
                  <InputText id="ny-ref" v-model="yearlyReference" maxlength="255" fluid />
                </div>
                <div class="col-12">
                  <Button type="submit" :label="yearlySaving ? t('Saving…') : t('Save yearly fee')" :disabled="yearlySaving" />
                </div>
              </form>
            </div>
          </template>
        </Card>
      </template>
    </template>
  </section>
</template>
