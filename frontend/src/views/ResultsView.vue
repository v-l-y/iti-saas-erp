<script setup lang="ts">
import { t } from '../i18n';
import { computed, onMounted, ref, watch } from 'vue';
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
import TabPanel from 'primevue/tabpanel';
import TabPanels from 'primevue/tabpanels';
import Tabs from 'primevue/tabs';
import Tag from 'primevue/tag';
import { api } from '../api';
import type { AttemptResult, ExamAttempt, ExamCycle, ResultCorrection, ResultList, ResultSubject, ResultTrainee } from '../api/types';
import { useClasses } from '../classes';
import CertificatesPanel from '../components/CertificatesPanel.vue';
import FormAlert from '../components/FormAlert.vue';
import { downloadCsv } from '../csv';
import { formatDateTime, indianToday } from '../format';
import { useAuthStore } from '../stores/auth';

/** `marks` holds what is typed for each subject: a number, AB for absent, or nothing yet. */
type Row = ResultTrainee & { current: ExamAttempt | null; marks: Record<number, string>; roll: string; withheld: boolean; why: string };

const auth = useAuthStore();
const { courseYears, courseYearId, courseYearOptions, loadClasses } = useClasses();
const instituteId = computed(() => auth.activeInstituteId);
const canView = computed(() => instituteId.value !== null && auth.canInInstitute('exam.view', instituteId.value));
const canManage = computed(() => instituteId.value !== null && auth.canInInstitute('exam.manage', instituteId.value));

const cycles = ref<ExamCycle[]>([]);
const cycleId = ref<number | null>(null);
const cycleOptions = computed(() => cycles.value.map((c) => ({ value: c.id, label: c.name })));
const activeTab = ref('results');
const list = ref<ResultList | null>(null);
const rows = ref<Row[]>([]);
const selected = ref<Row[]>([]);
const declaredOn = ref('');
const reference = ref('');
const cbtCentre = ref('');
const practicalCentre = ref('');
const loading = ref(false);
const working = ref(false);
const error = ref<unknown>(null);
const success = ref('');
const asking = ref<{ kind: 'correct' | 'remove'; row: Row; attempt: ExamAttempt } | null>(null);
const history = ref<ResultCorrection[]>([]);
const correction = ref({ subject: null as number | null, marks: '', order: '', reason: '' });

const resultLabels = computed<Record<AttemptResult, string>>(() => ({ PENDING: t('Result awaited'), PASS: t('Pass'), FAIL: t('Fail'), ABSENT: t('Absent'), WITHHELD: t('Withheld') }));
const labelOf = (a: { result: AttemptResult; promoted_with_back: boolean }) => (a.promoted_with_back ? t('Promoted with back') : resultLabels.value[a.result]);
const resultSeverity = { PENDING: 'info', PASS: 'success', FAIL: 'danger', ABSENT: 'danger', WITHHELD: 'warn' } as const;
const blockedLabels = computed<Record<string, string>>(() => ({
  ALREADY_PASSED: t('This year is passed already'),
  PREVIOUS_RESULT_PENDING: t('The previous result is still awaited'),
  ATTEMPTS_EXHAUSTED: t('All four attempts are used up'),
}));
const attemptLabel = (n: number) => (n === 1 ? t('Main exam') : t('Supplementary {n}', { n: n - 1 }));
const subjectOf = (id: number) => list.value?.subjects.find((s) => s.id === id);
const markText = (a: ExamAttempt, id: number) => {
  const s = a.subjects.find((x) => x.trade_subject_id === id);
  return !s ? '' : s.is_absent || s.result === 'ABSENT' ? 'AB' : s.marks_obtained === null ? '' : String(s.marks_obtained);
};
/** Marks this row may still change: everything in a draft, only the missing ones after the result. */
function canType(row: Row, subject: ResultSubject): boolean {
  if (!canManage.value || !row.open_subject_ids.includes(subject.id)) return false;
  if (subject.marks_source === 'ITI_FORMATIVE' && row.formative_marks[subject.id] !== undefined) return false;
  return !row.current?.result_declared_on || row.current.subjects.find((s) => s.trade_subject_id === subject.id)?.result === 'PENDING';
}
const correctable = computed(() => (asking.value?.attempt.subjects ?? []).map((s) => ({ value: s.trade_subject_id, label: `${subjectOf(s.trade_subject_id)?.name ?? ''} (${markText(asking.value!.attempt, s.trade_subject_id) || '—'} / ${s.max_marks})` })));

function scope(): { org: number; inst: number; year: number; cycle: number } | null {
  if (!auth.activeOrgId || instituteId.value === null || courseYearId.value === null || cycleId.value === null) return null;
  return { org: auth.activeOrgId, inst: instituteId.value, year: courseYearId.value, cycle: cycleId.value };
}

let latest = 0;
async function loadResults(): Promise<void> {
  list.value = null;
  rows.value = [];
  selected.value = [];
  asking.value = null;
  const at = scope();
  const ticket = ++latest;
  if (!at) return;
  loading.value = true;
  try {
    const result = await api.getExamResults(at.org, at.inst, at.year, at.cycle);
    if (ticket !== latest) return;
    list.value = result;
    rows.value = result.trainees.map((r) => {
      const current = r.attempts.find((a) => a.exam_cycle_id === at.cycle) ?? null;
      const marks = Object.fromEntries(r.open_subject_ids.map((id) => [id, current ? markText(current, id) : r.formative_marks[id] !== undefined ? String(r.formative_marks[id]) : '']));
      return { ...r, current, marks, roll: current?.exam_roll_number ?? '', withheld: current?.result === 'WITHHELD', why: '' };
    });
    // One centre for the class: the first trainee who has it.
    cbtCentre.value = rows.value.find((r) => r.current?.cbt_centre_name)?.current?.cbt_centre_name ?? '';
    practicalCentre.value = rows.value.find((r) => r.current?.practical_centre_name)?.current?.practical_centre_name ?? '';
  } catch (err) {
    if (ticket === latest) error.value = err;
  } finally {
    if (ticket === latest) loading.value = false;
  }
}

async function load(): Promise<void> {
  error.value = null;
  success.value = '';
  if (!canView.value) return;
  try {
    const [, masters] = await Promise.all([loadClasses(), api.listExamCycles()]);
    cycles.value = masters.examCycles;
    cycleId.value ??= masters.examCycles[0]?.id ?? null;
    await loadResults();
  } catch (err) {
    error.value = err;
  }
}

async function act(run: (at: NonNullable<ReturnType<typeof scope>>) => Promise<string>): Promise<void> {
  const at = scope();
  if (!at) return;
  success.value = '';
  error.value = null;
  working.value = true;
  try {
    const done = await run(at);
    await loadResults();
    success.value = done;
  } catch (err) {
    error.value = err;
  } finally {
    working.value = false;
  }
}

function parseMark(text: string, name: string): { marks_obtained: number | null; is_absent: boolean } {
  const value = text.trim().toUpperCase();
  if (value === 'AB') return { marks_obtained: null, is_absent: true };
  if (value === '') return { marks_obtained: null, is_absent: false };
  if (!/^\d+(\.\d{1,2})?$/.test(value)) throw new Error(t('Enter a number or AB for {name}.', { name }));
  return { marks_obtained: Number(value), is_absent: false };
}
const save = (declare: boolean) => act(async (at) => {
  if (declare && (!declaredOn.value || reference.value.trim().length < 2)) throw new Error(t('Enter the result date and where the result was published.'));
  const { results } = await api.saveExamResults(at.org, at.inst, {
    exam_cycle_id: at.cycle, course_year_id: at.year, ...(declare ? { result_declared_on: declaredOn.value, source_reference: reference.value.trim() } : {}),
    cbt_centre_name: cbtCentre.value.trim() || null, practical_centre_name: practicalCentre.value.trim() || null,
    trainees: selected.value.map((r) => ({
      enrollment_id: r.enrollment_id, exam_roll_number: r.roll.trim() || null, ...(declare ? { withheld: r.withheld } : {}), ...(r.why.trim() ? { without_eligibility_reason: r.why.trim() } : {}),
      marks: list.value!.subjects.filter((s) => canType(r, s)).map((s) => ({ trade_subject_id: s.id, ...parseMark(r.marks[s.id] ?? '', `${r.student_name}, ${s.name}`) })),
    })),
  });
  return declare ? t('Result declared for {n} trainees.', { n: results.length }) : t('Marks saved for {n} trainees. The result is not declared yet.', { n: results.length });
});

async function ask(kind: 'correct' | 'remove', row: Row): Promise<void> {
  correction.value = { subject: null, marks: '', order: '', reason: '' };
  history.value = [];
  const attempt = row.current!;
  asking.value = { kind, row, attempt };
  const at = scope();
  if (kind !== 'correct' || !at) return;
  try {
    const { corrections } = await api.listResultCorrections(at.org, at.inst, attempt.id);
    if (asking.value?.attempt.id === attempt.id) history.value = corrections;
  } catch (err) {
    error.value = err;
  }
}
const answer = () => act(async (at) => {
  const { kind, attempt } = asking.value!;
  const f = correction.value;
  if (f.reason.trim().length < 2) throw new Error(t('Enter a reason.'));
  if (kind === 'remove') {
    await api.removeExamAttempt(at.org, at.inst, attempt.id, f.reason.trim());
    return t('Entry removed.');
  }
  if (f.subject === null || f.order.trim().length < 2) throw new Error(t('Choose the subject and enter the order number.'));
  const { result } = await api.correctExamResult(at.org, at.inst, attempt.id, { trade_subject_id: f.subject, ...parseMark(f.marks, subjectOf(f.subject)?.name ?? ''), order_reference: f.order.trim(), reason: f.reason.trim() });
  return t('Marks corrected. Result: {result}', { result: resultLabels.value[result] });
});

function download(): void {
  const subjects = list.value!.subjects;
  const header = [t('PRN'), t('Student code'), t('Name'), t('Father name'), t('Roll number'), t('CBT centre'), t('Practical centre'), t('Attempt'), ...subjects.map((s) => `${s.name} (${s.max_marks})`), t('Total'), t('Maximum marks'), '%', t('OJT or project grade'), t('Result')];
  const body = rows.value.map((r) => [r.prn, r.student_code, r.student_name, r.father_name, r.current?.exam_roll_number, r.current?.cbt_centre_name, r.current?.practical_centre_name, r.current ? attemptLabel(r.current.attempt_no) : '', ...subjects.map((s) => (r.current ? markText(r.current, s.id) : '')),
    r.current?.total_marks, r.current?.max_marks, r.current?.percentage, r.current?.ojt_grade, r.current ? labelOf(r.current) : '']);
  downloadCsv(`results-${courseYears.value.find((y) => y.id === courseYearId.value)?.batch_code ?? ''}.csv`, [header, ...body]);
}

onMounted(() => void load());
watch(() => [auth.activeOrgId, auth.activeInstituteId], () => void load());
watch([courseYearId, cycleId], () => {
  success.value = '';
  error.value = null;
  void loadResults();
});
</script>

<template>
  <section class="flex flex-column gap-3">
    <div>
      <h1 class="m-0">{{ t('Results and certificates') }}</h1>
      <p class="m-0 mt-1">{{ auth.activeInstitute?.official_name ?? t('No institute selected') }}</p>
    </div>

    <Card v-if="instituteId === null">
      <template #content><p class="m-0">{{ t('Select an institute in the header to see results.') }}</p></template>
    </Card>
    <Card v-else-if="!canView">
      <template #content><p class="m-0">{{ t('You do not have permission to view exams for this institute.') }}</p></template>
    </Card>

    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
      <FormAlert :error="error" />
      <Card>
        <template #content>
          <p v-if="courseYears.length === 0" class="m-0">{{ t('No batch has started training yet. Create a batch first.') }}</p>
          <div v-else class="grid formgrid">
            <div class="field col-12 md:col-7 mb-0"><label for="rs-class">{{ t('Batch and year') }}</label><Select v-model="courseYearId" input-id="rs-class" :options="courseYearOptions" option-label="label" option-value="value" fluid /></div>
            <div v-if="activeTab === 'results'" class="field col-12 md:col-5 mb-0"><label for="rs-cycle">{{ t('Exam cycle') }}</label><Select v-model="cycleId" input-id="rs-cycle" :options="cycleOptions" option-label="label" option-value="value" fluid /></div>
          </div>
        </template>
      </Card>

      <Tabs v-if="courseYearId !== null" v-model:value="activeTab">
        <TabList>
          <Tab value="results">{{ t('Results') }}</Tab>
          <Tab value="certificates">{{ t('Certificates') }}</Tab>
        </TabList>
        <TabPanels>
          <TabPanel value="results">
            <p v-if="cycles.length === 0" class="m-0">{{ t('No exam cycles yet.') }} {{ t('The platform administrator adds them under Masters.') }}</p>
            <p v-else-if="loading" class="m-0">{{ t('Loading…') }}</p>
            <p v-else-if="list && list.subjects.length === 0" class="m-0">{{ t('This trade has no subjects for the course year.') }} {{ t('The platform administrator adds them under Masters.') }}</p>
            <div v-else-if="list" class="flex flex-column gap-3">
              <small>{{ t('Type AB for an absent trainee. Theory and practical marks left empty count as absent when the result is declared; the result waits for OJT or project marks.') }}</small>
              <div v-if="rows.length > 0"><Button size="small" severity="secondary" :label="t('Download list (CSV)')" @click="download" /></div>
              <DataTable v-model:selection="selected" :value="rows" data-key="enrollment_id" scrollable>
                <template #empty>{{ t('No trainees are enrolled in this batch.') }}</template>
                <Column v-if="canManage" selection-mode="multiple" />
                <Column :header="t('Trainee')">
                  <template #body="{ data }">
                    {{ data.student_name }}<br /><small>{{ data.student_code }} · {{ t('PRN') }}: {{ data.prn ?? '—' }}</small>
                    <template v-for="a in data.attempts" :key="a.id"><template v-if="a !== data.current"><br /><small>{{ attemptLabel(a.attempt_no) }}: {{ labelOf(a) }} ({{ a.exam_cycle_name }})</small></template></template>
                  </template>
                </Column>
                <Column :header="t('Roll number')"><template #body="{ data }"><InputText v-if="canManage && (data.current || data.next_attempt_no)" v-model="data.roll" maxlength="40" class="w-7rem" :aria-label="`${t('Roll number')} ${data.student_name}`" /><span v-else>{{ data.roll }}</span></template></Column>
                <Column v-for="s in list.subjects" :key="s.id">
                  <template #header><span>{{ s.name }}<br /><small>{{ t('pass {pass} of {max}', { pass: s.pass_marks, max: s.max_marks }) }}</small></span></template>
                  <template #body="{ data }">
                    <InputText v-if="canType(data, s)" v-model="data.marks[s.id]" class="w-5rem" :aria-label="`${s.name} ${data.student_name}`" />
                    <span v-else-if="data.open_subject_ids.includes(s.id)">{{ data.marks[s.id] || '—' }}</span>
                    <small v-else>{{ data.attempts.length > 0 ? t('Passed before') : '—' }}</small>
                  </template>
                </Column>
                <Column :header="t('Result')">
                  <template #body="{ data }">
                    <div class="flex flex-column gap-1 align-items-start">
                      <template v-if="data.current">
                        <small>{{ attemptLabel(data.current.attempt_no) }}</small>
                        <Tag :value="labelOf(data.current)" :severity="data.current.promoted_with_back ? 'warn' : resultSeverity[data.current.result as AttemptResult]" />
                        <small v-if="data.current.percentage !== null">{{ data.current.total_marks }} / {{ data.current.max_marks }} ({{ data.current.percentage }}%)</small>
                        <small v-if="data.current.ojt_grade">{{ t('OJT or project grade') }}: {{ data.current.ojt_grade }}</small>
                        <small v-if="data.current.result_declared_on">{{ data.current.result_declared_on }} · {{ data.current.source_reference }}</small>
                        <Button v-if="canManage && data.current.result_declared_on" size="small" variant="text" :label="t('Correct by order')" :disabled="working" @click="ask('correct', data)" />
                        <Button v-else-if="canManage" size="small" variant="text" severity="danger" :label="t('Remove entry')" :disabled="working" @click="ask('remove', data)" />
                      </template>
                      <small v-else-if="data.blocked">{{ blockedLabels[data.blocked] ?? data.blocked }}</small>
                      <template v-else>
                        <small>{{ attemptLabel(data.next_attempt_no) }}</small>
                        <template v-if="!data.eligible">
                          <small>{{ t('Eligibility is not uploaded for this exam.') }}</small>
                          <InputText v-if="canManage" v-model="data.why" class="w-10rem" maxlength="200" :placeholder="t('Reason, if the exam was before this software')" :aria-label="`${t('Reason')} ${data.student_name}`" />
                        </template>
                      </template>
                      <span v-if="canManage && (data.next_attempt_no || (data.current && (!data.current.result_declared_on || data.current.result === 'WITHHELD')))" class="flex align-items-center gap-2">
                        <Checkbox v-model="data.withheld" binary :input-id="`withheld-${data.enrollment_id}`" /><label :for="`withheld-${data.enrollment_id}`">{{ t('Withheld') }}</label>
                      </span>
                    </div>
                  </template>
                </Column>
              </DataTable>
              <form v-if="canManage && rows.length > 0" class="grid formgrid" novalidate @submit.prevent="save(true)">
                <div class="field col-12 md:col-6"><label for="rs-cbt">{{ t('CBT centre') }}</label><InputText id="rs-cbt" v-model="cbtCentre" maxlength="200" fluid /></div>
                <div class="field col-12 md:col-6"><label for="rs-practical">{{ t('Practical centre') }}</label><InputText id="rs-practical" v-model="practicalCentre" maxlength="200" fluid /></div>
                <div class="field col-12 md:col-3"><label for="rs-date">{{ t('Result date') }}</label><InputText id="rs-date" v-model="declaredOn" type="date" :max="indianToday()" fluid /></div>
                <div class="field col-12 md:col-9"><label for="rs-ref">{{ t('Where the result was published (order or SIDH page)') }}</label><InputText id="rs-ref" v-model="reference" maxlength="255" fluid /></div>
                <div class="col-12 flex flex-wrap gap-2">
                  <Button type="button" severity="secondary" :label="t('Save marks ({n})', { n: selected.length })" :disabled="working || selected.length === 0" @click="save(false)" />
                  <Button type="submit" :label="t('Declare result ({n})', { n: selected.length })" :disabled="working || selected.length === 0" />
                </div>
                <small class="col-12 mt-2">{{ t('After the result is declared, marks change only by a correction with an order number.') }}</small>
              </form>
            </div>
          </TabPanel>
          <TabPanel value="certificates">
            <CertificatesPanel v-if="activeTab === 'certificates' && instituteId !== null" :institute-id="instituteId" :course-year-id="courseYearId" />
          </TabPanel>
        </TabPanels>
      </Tabs>

      <form v-if="asking" class="flex flex-column gap-2" novalidate @submit.prevent="answer">
        <h3 class="m-0">{{ asking.kind === 'correct' ? t('Correct the marks of {name}', { name: asking.row.student_name }) : t('Remove the exam entry of {name}', { name: asking.row.student_name }) }}</h3>
        <template v-if="asking.kind === 'correct'">
          <DataTable v-if="history.length > 0" :value="history" data-key="id" data-testid="result-corrections">
            <Column :header="t('Subject')" field="subject_name" />
            <Column :header="t('Old marks')"><template #body="{ data }">{{ data.old_marks ?? 'AB' }}</template></Column>
            <Column :header="t('New marks')"><template #body="{ data }">{{ data.new_marks ?? 'AB' }}</template></Column>
            <Column :header="t('Order number')" field="order_reference" />
            <Column :header="t('Reason')" field="reason" />
            <Column :header="t('By')"><template #body="{ data }">{{ data.corrected_by_name }}<br /><small>{{ formatDateTime(data.corrected_at) }}</small></template></Column>
          </DataTable>
          <label for="rs-subject">{{ t('Subject *') }}</label>
          <Select v-model="correction.subject" input-id="rs-subject" :options="correctable" option-label="label" option-value="value" />
          <label for="rs-marks">{{ t('New marks (AB for absent) *') }}</label>
          <InputText id="rs-marks" v-model="correction.marks" />
          <label for="rs-order">{{ t('Order number *') }}</label>
          <InputText id="rs-order" v-model="correction.order" maxlength="255" />
        </template>
        <label for="rs-reason">{{ t('Reason') }} *</label>
        <InputText id="rs-reason" v-model="correction.reason" maxlength="255" />
        <div class="flex flex-wrap gap-2">
          <Button type="submit" :label="t('Confirm')" :disabled="working" />
          <Button type="button" severity="secondary" :label="t('Cancel')" @click="asking = null" />
        </div>
      </form>
    </template>
  </section>
</template>
