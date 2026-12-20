<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { api } from '../api';
import type {
  AcademicSession,
  ExamCycle,
  Intake,
  MasterCycleBody,
  MasterSessionBody,
  MasterSubjectBody,
  MasterTradeBody,
  PlanSummary,
  Trade,
  TradeSubject,
} from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import MasterForm from '../components/MasterForm.vue';
import { t } from '../i18n';
import { useAuthStore } from '../stores/auth';
import {
  CYCLE_DEFAULTS,
  CYCLE_FIELDS,
  SESSION_FIELDS,
  TRADE_DEFAULTS,
  TRADE_FIELDS,
  emptyValues,
  subjectFields,
  type MasterField,
} from './masterFields';

const auth = useAuthStore();

type Tab = 'plans' | 'trades' | 'sessions' | 'exam-cycles';
type EditorKind = 'trades' | 'subjects' | 'sessions' | 'exam-cycles';
const TABS: { key: Tab; label: string }[] = [
  { key: 'plans', label: 'Plans' },
  { key: 'trades', label: 'Trades and subjects' },
  { key: 'sessions', label: 'Sessions and intakes' },
  { key: 'exam-cycles', label: 'Exam cycles' },
];

const isPlatform = computed(() => auth.user?.userType === 'PLATFORM');

const tab = ref<Tab>('plans');
const loading = ref(false);
const error = ref<unknown>(null);
const success = ref('');

const plans = ref<PlanSummary[]>([]);
const trades = ref<Trade[]>([]);
const sessions = ref<AcademicSession[]>([]);
const intakes = ref<Intake[]>([]);
const examCycles = ref<ExamCycle[]>([]);
const cyclesLoaded = ref(false);

const selectedTrade = ref<Trade | null>(null);
const subjects = ref<TradeSubject[]>([]);
const subjectsLoading = ref(false);

const editor = ref<{ kind: EditorKind; id: number | null } | null>(null);
const values = ref<Record<string, string>>({});
const formError = ref<unknown>(null);
const saving = ref(false);

function formatDate(value: string | null): string {
  return value ? value.slice(0, 10) : '—';
}

function formatLimit(value: number | null): string {
  return value === null ? '∞' : String(value);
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

async function loadExamCycles(): Promise<void> {
  if (cyclesLoaded.value) return;
  try {
    examCycles.value = (await api.listExamCycles()).examCycles;
    cyclesLoaded.value = true;
  } catch (err) {
    error.value = err;
  }
}

async function selectTab(next: Tab): Promise<void> {
  tab.value = next;
  if (next === 'exam-cycles') await loadExamCycles();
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
  if (kind === 'trades') return TRADE_FIELDS;
  if (kind === 'sessions') return SESSION_FIELDS;
  if (kind === 'exam-cycles') return CYCLE_FIELDS;
  return subjectFields(trades.value);
}

const formFields = computed<MasterField[]>(() => (editor.value ? fieldsFor(editor.value.kind) : []));

const formTitle = computed(() => {
  const current = editor.value;
  if (!current) return '';
  const editing = current.id !== null;
  if (current.kind === 'trades') return editing ? 'Edit trade' : 'Add trade';
  if (current.kind === 'subjects') return editing ? 'Edit subject' : 'Add subject';
  if (current.kind === 'sessions') return editing ? 'Edit academic session' : 'Add academic session';
  return editing ? 'Edit exam cycle' : 'Add exam cycle';
});

function openCreate(kind: EditorKind, defaults: Record<string, string> = {}): void {
  editor.value = { kind, id: null };
  values.value = { ...emptyValues(fieldsFor(kind)), ...defaults };
  formError.value = null;
  success.value = '';
}

function openEdit(kind: EditorKind, id: number, row: object): void {
  editor.value = { kind, id };
  const next = emptyValues(fieldsFor(kind));
  const record = row as Record<string, unknown>;
  for (const field of fieldsFor(kind)) {
    const raw = record[field.key];
    next[field.key] = raw === null || raw === undefined ? (field.type === 'checkbox' ? '0' : '') : String(raw);
  }
  values.value = next;
  formError.value = null;
  success.value = '';
}

function closeEditor(): void {
  editor.value = null;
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

async function refreshList(kind: EditorKind): Promise<void> {
  if (kind === 'exam-cycles') {
    cyclesLoaded.value = false;
    await loadExamCycles();
    return;
  }
  await loadBase();
  if (kind === 'subjects' && selectedTrade.value) await showSubjects(selectedTrade.value);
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
    if (current.kind === 'trades') {
      if (current.id === null) await api.createTrade(tradePayload());
      else await api.updateTrade(current.id, tradePayload());
    } else if (current.kind === 'sessions') {
      if (current.id === null) await api.createAcademicSession(sessionPayload());
      else await api.updateAcademicSession(current.id, sessionPayload());
    } else if (current.kind === 'exam-cycles') {
      if (current.id === null) await api.createExamCycle(cyclePayload());
      else await api.updateExamCycle(current.id, cyclePayload());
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
  <section class="page">
    <div class="page-head">
      <div>
        <h1>{{ t('Platform masters') }}</h1>
        <p class="muted">
          {{ t('Global lists that every organization uses: plans, trades and subjects, sessions and intakes, exam cycles.') }}
        </p>
      </div>
    </div>

    <div v-if="!isPlatform" class="card">
      <p>{{ t('Only platform administrators can see this page.') }}</p>
    </div>

    <template v-else>
      <FormAlert :error="error" />
      <div v-if="success" class="alert alert-success" role="status">{{ success }}</div>

      <div class="form-actions" role="tablist" :aria-label="t('Masters')" data-testid="master-tabs">
        <button
          v-for="item in TABS"
          :key="item.key"
          type="button"
          role="tab"
          class="btn btn-small"
          :class="tab === item.key ? 'btn-primary' : 'btn-secondary'"
          :aria-selected="tab === item.key"
          :data-testid="`tab-${item.key}`"
          @click="selectTab(item.key)"
        >
          {{ t(item.label) }}
        </button>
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

      <div v-if="loading && plans.length === 0" class="card">
        <p class="muted">{{ t('Loading…') }}</p>
      </div>

      <div v-else-if="tab === 'plans'" class="card">
        <div class="table-wrap">
          <table class="data-table" data-testid="master-plans">
            <thead>
              <tr>
                <th>{{ t('Code') }}</th>
                <th>{{ t('Name') }}</th>
                <th>{{ t('Billing cycle') }}</th>
                <th>{{ t('Price') }}</th>
                <th>{{ t('Institutes') }}</th>
                <th>{{ t('Students') }}</th>
                <th>{{ t('Users') }}</th>
                <th>{{ t('Trial days') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="plan in plans" :key="plan.code">
                <td><code>{{ plan.code }}</code></td>
                <td>{{ plan.name }}</td>
                <td>{{ t(plan.billing_cycle) }}</td>
                <td>{{ plan.currency }} {{ plan.price }}</td>
                <td>{{ formatLimit(plan.max_institutes) }}</td>
                <td>{{ formatLimit(plan.max_students) }}</td>
                <td>{{ formatLimit(plan.max_users) }}</td>
                <td>{{ plan.trial_days }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <template v-else-if="tab === 'trades'">
        <div class="card">
          <div class="section-head">
            <h2>{{ t('Trades') }}</h2>
            <button
              type="button"
              class="btn btn-primary btn-small"
              data-testid="add-trade"
              @click="openCreate('trades', TRADE_DEFAULTS)"
            >
              {{ t('Add trade') }}
            </button>
          </div>
          <div class="table-wrap">
            <table class="data-table" data-testid="master-trades">
              <thead>
                <tr>
                  <th>{{ t('Code') }}</th>
                  <th>{{ t('Name') }}</th>
                  <th>{{ t('Type') }}</th>
                  <th>{{ t('Duration (months)') }}</th>
                  <th>{{ t('Seats per unit') }}</th>
                  <th>{{ t('NSQF level') }}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="trade in trades" :key="trade.id">
                  <td><code>{{ trade.dgt_trade_code }}</code></td>
                  <td>{{ trade.name }}</td>
                  <td>{{ t(trade.trade_type) }}</td>
                  <td>{{ trade.duration_months }}</td>
                  <td>{{ trade.seats_per_unit }}</td>
                  <td>{{ trade.nsqf_level ?? '—' }}</td>
                  <td class="actions">
                    <button type="button" class="btn btn-secondary btn-small" @click="showSubjects(trade)">
                      {{ t('View subjects') }}
                    </button>
                    <button
                      type="button"
                      class="btn btn-secondary btn-small"
                      :data-testid="`edit-trade-${trade.id}`"
                      @click="openEdit('trades', trade.id, trade)"
                    >
                      {{ t('Edit') }}
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div v-if="selectedTrade" class="card">
          <div class="section-head">
            <h2>{{ t('Subjects of {trade}', { trade: selectedTrade.name }) }}</h2>
            <button
              type="button"
              class="btn btn-primary btn-small"
              data-testid="add-subject"
              @click="openCreate('subjects', { cts_trade_id: String(selectedTrade.id) })"
            >
              {{ t('Add subject') }}
            </button>
          </div>
          <p v-if="subjectsLoading" class="muted">{{ t('Loading…') }}</p>
          <p v-else-if="subjects.length === 0" class="muted">{{ t('No subjects for this trade yet.') }}</p>
          <div v-else class="table-wrap">
            <table class="data-table" data-testid="master-subjects">
              <thead>
                <tr>
                  <th>{{ t('Year') }}</th>
                  <th>{{ t('Code') }}</th>
                  <th>{{ t('Name') }}</th>
                  <th>{{ t('Assessment type') }}</th>
                  <th>{{ t('Marks') }}</th>
                  <th>{{ t('Status') }}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="subject in subjects" :key="subject.id">
                  <td>{{ subject.course_year }}</td>
                  <td><code>{{ subject.subject_code }}</code></td>
                  <td>{{ subject.name }}</td>
                  <td>{{ subject.assessment_type }}</td>
                  <td>{{ subject.pass_marks }} / {{ subject.max_marks }}</td>
                  <td>{{ t(subject.status) }}</td>
                  <td class="actions">
                    <button
                      type="button"
                      class="btn btn-secondary btn-small"
                      :data-testid="`edit-subject-${subject.id}`"
                      @click="openEdit('subjects', subject.id, subject)"
                    >
                      {{ t('Edit') }}
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </template>

      <template v-else-if="tab === 'sessions'">
        <div class="card">
          <div class="section-head">
            <h2>{{ t('Academic sessions') }}</h2>
            <button type="button" class="btn btn-primary btn-small" data-testid="add-session" @click="openCreate('sessions')">
              {{ t('Add academic session') }}
            </button>
          </div>
          <div class="table-wrap">
            <table class="data-table" data-testid="master-sessions">
              <thead>
                <tr>
                  <th>{{ t('Year') }}</th>
                  <th>{{ t('Code') }}</th>
                  <th>{{ t('Name') }}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="session in sessions" :key="session.id">
                  <td>{{ session.session_year }}</td>
                  <td><code>{{ session.session_code }}</code></td>
                  <td>{{ session.label }}</td>
                  <td class="actions">
                    <button
                      type="button"
                      class="btn btn-secondary btn-small"
                      :data-testid="`edit-session-${session.id}`"
                      @click="openEdit('sessions', session.id, session)"
                    >
                      {{ t('Edit') }}
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h2>{{ t('Intakes') }}</h2>
          <p v-if="intakes.length === 0" class="muted">{{ t('No intakes yet.') }}</p>
          <div v-else class="table-wrap">
            <table class="data-table" data-testid="master-intakes">
              <thead>
                <tr>
                  <th>{{ t('Session') }}</th>
                  <th>{{ t('Pattern') }}</th>
                  <th>{{ t('Admission window') }}</th>
                  <th>{{ t('Training start') }}</th>
                  <th>{{ t('PRN cut-off') }}</th>
                  <th>{{ t('Status') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="intake in intakes" :key="intake.id">
                  <td>{{ intake.session_label }}</td>
                  <td>{{ intake.training_pattern }}</td>
                  <td>{{ formatRange(intake.admission_start_date, intake.admission_end_date) }}</td>
                  <td>{{ formatDate(intake.training_start_date) }}</td>
                  <td>{{ formatDate(intake.prn_cutoff_date) }}</td>
                  <td>{{ t(intake.status) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </template>

      <div v-else class="card">
        <div class="section-head">
          <h2>{{ t('Exam cycles') }}</h2>
          <button
            type="button"
            class="btn btn-primary btn-small"
            data-testid="add-cycle"
            @click="openCreate('exam-cycles', CYCLE_DEFAULTS)"
          >
            {{ t('Add exam cycle') }}
          </button>
        </div>
        <p v-if="examCycles.length === 0" class="muted">{{ t('No exam cycles yet.') }}</p>
        <div v-else class="table-wrap">
          <table class="data-table" data-testid="master-exam-cycles">
            <thead>
              <tr>
                <th>{{ t('Code') }}</th>
                <th>{{ t('Name') }}</th>
                <th>{{ t('Type') }}</th>
                <th>{{ t('Entry window') }}</th>
                <th>{{ t('Exam dates') }}</th>
                <th>{{ t('Min attendance') }}</th>
                <th>{{ t('Min FA') }}</th>
                <th>{{ t('CBT fee') }}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="cycle in examCycles" :key="cycle.id">
                <td><code>{{ cycle.code }}</code></td>
                <td>{{ cycle.name }}</td>
                <td>{{ cycle.cycle_type }}</td>
                <td>{{ formatRange(cycle.eligibility_entry_start, cycle.eligibility_entry_end) }}</td>
                <td>{{ formatRange(cycle.exam_start_date, cycle.exam_end_date) }}</td>
                <td>{{ cycle.min_attendance_pct }}%</td>
                <td>{{ cycle.min_fa_pct }}%</td>
                <td>{{ cycle.cbt_fee_per_trainee ?? '—' }}</td>
                <td class="actions">
                  <button
                    type="button"
                    class="btn btn-secondary btn-small"
                    :data-testid="`edit-cycle-${cycle.id}`"
                    @click="openEdit('exam-cycles', cycle.id, cycle)"
                  >
                    {{ t('Edit') }}
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </section>
</template>
