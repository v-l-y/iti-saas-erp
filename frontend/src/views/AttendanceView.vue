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
import SelectButton from 'primevue/selectbutton';
import Tab from 'primevue/tab';
import TabList from 'primevue/tablist';
import TabPanel from 'primevue/tabpanel';
import TabPanels from 'primevue/tabpanels';
import Tabs from 'primevue/tabs';
import Tag from 'primevue/tag';
import { api } from '../api';
import type { AttendanceCourseYear, AttendanceDailyRow, AttendanceDayType, AttendanceMark, AttendanceMakeup, AttendanceMonthlyRow, AttendanceSummary, AttendanceSummaryRow, ExamCycle, WorkingDay } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import { indianToday } from '../format';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const instituteId = computed(() => auth.activeInstituteId);
const canView = computed(() => instituteId.value !== null && auth.canInInstitute('training.view', instituteId.value));
const canMark = computed(() => instituteId.value !== null && auth.canInInstitute('training.manage', instituteId.value));
const canApproveMakeup = computed(() => instituteId.value !== null && auth.canInInstitute('exam.manage', instituteId.value));

const today = indianToday();

const courseYears = ref<AttendanceCourseYear[]>([]);
const courseYearId = ref<number | null>(null);
const courseYear = computed(() => courseYears.value.find((y) => y.id === courseYearId.value) ?? null);
const courseYearOptions = computed(() => courseYears.value.map((y) => ({ value: y.id, label: `${y.batch_code} · ${y.trade_name} · ${t('Year {n}', { n: y.course_year })} · ${y.session_label}` })));
const activeTab = ref('daily');
const loading = ref(false);
const working = ref(false);
const error = ref<unknown>(null);
const success = ref('');

const date = ref(today);
const day = ref<WorkingDay | null>(null);
const dayLoaded = ref(false);
const daily = ref<(AttendanceDailyRow & { next: AttendanceMark | null })[]>([]);
const correctionReason = ref('');

const month = ref(today.slice(0, 7));
const days = ref<(WorkingDay & { savedType: AttendanceDayType; savedRemarks: string })[]>([]);
const fillFrom = ref('');
const fillTo = ref('');
const weeklyOff = ref('SUN');

const monthly = ref<(AttendanceMonthlyRow & { present: string })[]>([]);
const monthlyWorkingDays = ref('');

const examCycles = ref<ExamCycle[]>([]);
const examCycleId = ref<number | null>(null);
const summary = ref<AttendanceSummary | null>(null);
const makeupFor = ref<AttendanceSummaryRow | null>(null);
const makeup = ref({ days: '', from: '', to: '', remarks: '' });

const markOptions = computed(() => {
  const options: { value: AttendanceMark; label: string }[] = [
    { value: 'PRESENT', label: t('Present') },
    { value: 'ABSENT', label: t('Absent') },
    { value: 'LEAVE', label: t('Leave') },
    { value: 'HALF_DAY', label: t('Half day') },
  ];
  if (day.value?.day_type === 'OJT') options.push({ value: 'OJT_PRESENT', label: t('Present at OJT') });
  return options;
});
const dayTypeOptions = computed(() => [
  { value: 'WORKING', label: t('Working day') },
  { value: 'HOLIDAY', label: t('Holiday') },
  { value: 'EXAM', label: t('Exam day') },
  { value: 'OJT', label: t('OJT day') },
]);
const weeklyOffOptions = computed(() => [
  { value: 'SUN', label: t('Sunday') },
  { value: 'SAT_SUN', label: t('Saturday and Sunday') },
  { value: 'NONE', label: t('None') },
]);
const cycleOptions = computed(() => examCycles.value.map((c) => ({ value: c.id, label: c.name })));
const resultLabels = computed<Record<AttendanceSummaryRow['result'], string>>(() => ({
  NO_DATA: t('No attendance yet'), OK: t('Enough'), OK_WITH_MAKEUP: t('Enough with makeup'), MAKEUP_POSSIBLE: t('Makeup needed'), SHORT: t('Short'),
}));
const resultSeverity = { NO_DATA: 'secondary', OK: 'success', OK_WITH_MAKEUP: 'success', MAKEUP_POSSIBLE: 'warn', SHORT: 'danger' } as const;

const needsReason = computed(() => date.value < today && daily.value.some((r) => r.mark !== null && r.next !== r.mark));
const markedCount = computed(() => daily.value.filter((r) => r.next !== null).length);
const presentCount = computed(() => daily.value.filter((r) => r.next === 'PRESENT' || r.next === 'OJT_PRESENT' || r.next === 'HALF_DAY').length);

function scope(): [number, number, number] | null {
  if (!auth.activeOrgId || instituteId.value === null || courseYearId.value === null) return null;
  return [auth.activeOrgId, instituteId.value, courseYearId.value];
}

let latest = 0;
/** Load the open tab. An answer that arrives after the user moved on is dropped. */
async function loadTab(): Promise<void> {
  error.value = null;
  makeupFor.value = null;
  const at = scope();
  if (!at) return;
  const ticket = ++latest;
  loading.value = true;
  try {
    if (activeTab.value === 'daily') {
      dayLoaded.value = false;
      daily.value = [];
      if (!date.value) return;
      const result = await api.getDailyAttendance(...at, date.value);
      if (ticket !== latest) return;
      day.value = result.day;
      daily.value = result.trainees.map((r) => ({ ...r, next: r.mark }));
      correctionReason.value = '';
      dayLoaded.value = true;
    } else if (activeTab.value === 'calendar') {
      days.value = [];
      if (!month.value) return;
      const result = await api.listWorkingDays(...at, month.value);
      if (ticket !== latest) return;
      days.value = result.days.map((d) => ({ ...d, remarks: d.remarks ?? '', savedType: d.day_type, savedRemarks: d.remarks ?? '' }));
    } else if (activeTab.value === 'monthly') {
      monthly.value = [];
      if (!month.value) return;
      const result = await api.getMonthlyAttendance(...at, month.value);
      if (ticket !== latest) return;
      monthly.value = result.trainees.map((r) => ({ ...r, present: r.present_days === null ? '' : String(r.present_days) }));
      const known = result.trainees.find((r) => r.working_days !== null);
      monthlyWorkingDays.value = known ? String(known.working_days) : '';
    } else {
      summary.value = null;
      const result = await api.getAttendanceSummary(...at, examCycleId.value);
      if (ticket !== latest) return;
      summary.value = result;
    }
  } catch (err) {
    if (ticket === latest) error.value = err;
  } finally {
    if (ticket === latest) loading.value = false;
  }
}

async function load(): Promise<void> {
  error.value = null;
  courseYears.value = [];
  courseYearId.value = null;
  if (!auth.activeOrgId || instituteId.value === null || !canView.value) return;
  try {
    const [years, cycles] = await Promise.all([api.listAttendanceCourseYears(auth.activeOrgId, instituteId.value), api.listExamCycles()]);
    courseYears.value = years.courseYears;
    examCycles.value = cycles.examCycles;
    const current = years.courseYears.find((y) => y.training_start_date <= today && y.expected_end_date >= today);
    courseYearId.value = (current ?? years.courseYears[0])?.id ?? null;
  } catch (err) {
    error.value = err;
  }
}

/** Run one change, show its message, and reload the open tab. */
async function act(run: (at: [number, number, number]) => Promise<string>): Promise<void> {
  const at = scope();
  if (!at) return;
  success.value = '';
  error.value = null;
  working.value = true;
  try {
    const done = await run(at);
    await loadTab();
    success.value = done;
  } catch (err) {
    error.value = err;
  } finally {
    working.value = false;
  }
}

function markAll(): void {
  for (const row of daily.value) if (row.next === null) row.next = 'PRESENT';
}

const recordDay = (day_type: AttendanceDayType) => act(async (at) => {
  await api.saveWorkingDays(...at, [{ work_date: date.value, day_type, remarks: null }]);
  return t('Calendar saved.');
});

const saveDaily = () => act(async (at) => {
  const marks = daily.value.filter((r) => r.next !== null).map((r) => ({ enrollment_id: r.enrollment_id, status: r.next! }));
  if (marks.length === 0) throw new Error(t('Mark at least one trainee.'));
  if (needsReason.value && !correctionReason.value.trim()) throw new Error(t('Enter a reason.'));
  await api.saveDailyAttendance(...at, { attendance_date: date.value, marks, correction_reason: correctionReason.value.trim() || undefined });
  return t('Attendance saved.');
});

const fillCalendar = () => act(async (at) => {
  if (!fillFrom.value || !fillTo.value) throw new Error(t('Choose both dates.'));
  const result = await api.fillWorkingDays(...at, { from_date: fillFrom.value, to_date: fillTo.value, weekly_off: weeklyOff.value === 'SUN' ? [0] : weeklyOff.value === 'SAT_SUN' ? [0, 6] : [] });
  month.value = fillFrom.value.slice(0, 7);
  return t('{n} days added to the calendar.', { n: result.added });
});

const saveDays = () => act(async (at) => {
  const changed = days.value.filter((d) => d.day_type !== d.savedType || (d.remarks ?? '') !== d.savedRemarks);
  if (changed.length === 0) throw new Error(t('Nothing has changed.'));
  await api.saveWorkingDays(...at, changed.map((d) => ({ work_date: d.work_date, day_type: d.day_type, remarks: d.remarks?.trim() || null })));
  return t('Calendar saved.');
});

const removeDay = (date: string) => act(async (at) => {
  await api.deleteWorkingDay(...at, date);
  return t('Day removed from the calendar.');
});

const saveMonthly = () => act(async (at) => {
  const trainees = monthly.value
    .filter((r) => !r.has_daily_marks && (r.present.trim() !== '' || r.present_days !== null))
    .map((r) => ({ enrollment_id: r.enrollment_id, present_days: r.present.trim() === '' ? null : Number(r.present) }));
  if (trainees.length === 0) throw new Error(t('Enter the days present for at least one trainee.'));
  if (monthlyWorkingDays.value.trim() === '' && trainees.some((r) => r.present_days !== null)) throw new Error(t('Enter the working days of the month.'));
  await api.saveMonthlyAttendance(...at, { month: month.value, working_days: Number(monthlyWorkingDays.value || 0), trainees });
  return t('Attendance saved.');
});

function openMakeup(row: AttendanceSummaryRow): void {
  makeupFor.value = row;
  const missing = (row.working_days * summary.value!.min_attendance_pct) / 100 - row.present_days;
  makeup.value = { days: String(Math.ceil(missing * 2 - 1e-9) / 2), from: '', to: '', remarks: '' };
}
const saveMakeup = () => act(async (at) => {
  if (!makeup.value.days.trim() || !makeup.value.from || !makeup.value.to) throw new Error(t('Enter the makeup days and both dates.'));
  await api.createMakeup(...at, {
    enrollment_id: makeupFor.value!.enrollment_id, exam_cycle_id: examCycleId.value!, makeup_days: Number(makeup.value.days), from_date: makeup.value.from, to_date: makeup.value.to, remarks: makeup.value.remarks.trim() || null,
  });
  return t('Makeup approved.');
});
const finishMakeup = (row: AttendanceMakeup, status: 'COMPLETED' | 'CANCELLED') => act(async ([orgId, instId]) => {
  await api.updateMakeup(orgId, instId, row.id, { status });
  return t('Makeup updated.');
});
const traineeName = (enrollmentId: number) => summary.value?.trainees.find((r) => r.enrollment_id === enrollmentId)?.student_name ?? '—';
const hasMakeup = (row: AttendanceSummaryRow) => summary.value!.makeups.some((m) => m.enrollment_id === row.enrollment_id && m.exam_cycle_id === examCycleId.value && m.status !== 'CANCELLED');
const weekday = (iso: string) => t(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(`${iso}T00:00:00Z`).getUTCDay()]!);

onMounted(() => void load());
watch(() => [auth.activeOrgId, auth.activeInstituteId], () => {
  success.value = '';
  void load();
});
watch(courseYear, (year) => {
  success.value = '';
  if (!year) return;
  // Stay inside the training period of the chosen class.
  const clamp = (value: string) => (value < year.training_start_date ? year.training_start_date : value > year.expected_end_date ? year.expected_end_date : value);
  date.value = clamp(date.value || today);
  month.value = clamp(`${month.value || today.slice(0, 7)}-28`).slice(0, 7);
  fillFrom.value = year.training_start_date;
  fillTo.value = year.expected_end_date;
});
watch([courseYearId, activeTab, date, month, examCycleId], () => {
  success.value = '';
  void loadTab();
});
</script>

<template>
  <section class="flex flex-column gap-3">
    <div>
      <h1 class="m-0">{{ t('Attendance') }}</h1>
      <p class="m-0 mt-1">{{ auth.activeInstitute?.official_name ?? t('No institute selected') }}</p>
    </div>

    <Card v-if="instituteId === null">
      <template #content><p class="m-0">{{ t('Select an institute in the header to mark attendance.') }}</p></template>
    </Card>
    <Card v-else-if="!canView">
      <template #content><p class="m-0">{{ t('You do not have permission to view attendance for this institute.') }}</p></template>
    </Card>

    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
      <FormAlert :error="error" />
      <Card>
        <template #content>
          <p v-if="courseYears.length === 0" class="m-0">{{ t('No batch has started training yet. Create a batch first.') }}</p>
          <div v-else class="field m-0">
            <label for="att-class">{{ t('Batch and year') }}</label>
            <Select v-model="courseYearId" input-id="att-class" :options="courseYearOptions" option-label="label" option-value="value" fluid />
            <small v-if="courseYear">{{ t('Training period') }}: {{ courseYear.training_start_date }} – {{ courseYear.expected_end_date }}</small>
          </div>
        </template>
      </Card>

      <Tabs v-if="courseYear" v-model:value="activeTab">
        <TabList>
          <Tab value="daily">{{ t('Daily attendance') }}</Tab>
          <Tab value="calendar">{{ t('Working days') }}</Tab>
          <Tab value="monthly">{{ t('Monthly totals') }}</Tab>
          <Tab value="summary">{{ t('Percentage and makeup') }}</Tab>
        </TabList>
        <TabPanels>
          <TabPanel value="daily">
            <div class="flex flex-column gap-3">
              <div class="flex flex-wrap align-items-end gap-3">
                <div class="flex flex-column gap-1">
                  <label for="att-date">{{ t('Date') }}</label>
                  <InputText id="att-date" v-model="date" type="date" :min="courseYear.training_start_date" :max="courseYear.expected_end_date" />
                </div>
                <Tag v-if="day" :value="dayTypeOptions.find((o) => o.value === day!.day_type)?.label" :severity="day.day_type === 'HOLIDAY' ? 'warn' : 'info'" />
                <span v-if="day?.remarks">{{ day.remarks }}</span>
              </div>
              <p v-if="loading" class="m-0">{{ t('Loading…') }}</p>
              <template v-else-if="dayLoaded && !day">
                <p class="m-0">{{ t('This date is not in the calendar yet.') }}</p>
                <div v-if="canMark" class="flex flex-wrap gap-2">
                  <Button :label="t('Add as working day')" :disabled="working" @click="recordDay('WORKING')" />
                  <Button severity="secondary" :label="t('Add as holiday')" :disabled="working" @click="recordDay('HOLIDAY')" />
                </div>
              </template>
              <p v-else-if="day?.day_type === 'HOLIDAY'" class="m-0">{{ t('Holiday: no attendance on this date.') }}</p>
              <p v-else-if="dayLoaded && daily.length === 0" class="m-0">{{ t('No trainees are enrolled in this batch.') }}</p>
              <template v-else-if="dayLoaded">
                <div class="flex flex-wrap align-items-center gap-3">
                  <Button v-if="canMark && date <= today" severity="secondary" :label="t('Mark the rest present')" :disabled="working" @click="markAll" />
                  <span>{{ t('Marked {marked} of {total} · present {present}', { marked: markedCount, total: daily.length, present: presentCount }) }}</span>
                </div>
                <DataTable :value="daily" data-key="enrollment_id">
                  <Column :header="t('Trainee')"><template #body="{ data }">{{ data.student_name }}<br /><small>{{ data.student_code }} · {{ data.father_name }}</small></template></Column>
                  <Column :header="t('Attendance')">
                    <template #body="{ data }">
                      <SelectButton v-model="data.next" :options="markOptions" option-label="label" option-value="value" :allow-empty="false" size="small" :disabled="!canMark || working || date > today" :aria-label="data.student_name" />
                    </template>
                  </Column>
                  <Column :header="t('Marked by')"><template #body="{ data }">{{ data.marked_by_name ?? '—' }}<br v-if="data.correction_reason" /><small v-if="data.correction_reason">{{ data.correction_reason }}</small></template></Column>
                </DataTable>
                <template v-if="canMark && date <= today">
                  <div v-if="needsReason" class="flex flex-column gap-1">
                    <label for="att-reason">{{ t('Reason for the correction *') }}</label>
                    <InputText id="att-reason" v-model="correctionReason" maxlength="255" />
                  </div>
                  <div><Button :label="working ? t('Saving…') : t('Save attendance')" :disabled="working" @click="saveDaily" /></div>
                </template>
              </template>
            </div>
          </TabPanel>

          <TabPanel value="calendar">
            <div class="flex flex-column gap-3">
              <form v-if="canMark" class="flex flex-wrap align-items-end gap-3" novalidate @submit.prevent="fillCalendar">
                <div class="flex flex-column gap-1">
                  <label for="cal-from">{{ t('From date') }}</label>
                  <InputText id="cal-from" v-model="fillFrom" type="date" />
                </div>
                <div class="flex flex-column gap-1">
                  <label for="cal-to">{{ t('To date') }}</label>
                  <InputText id="cal-to" v-model="fillTo" type="date" />
                </div>
                <div class="flex flex-column gap-1">
                  <label for="cal-off">{{ t('Weekly off') }}</label>
                  <Select v-model="weeklyOff" input-id="cal-off" :options="weeklyOffOptions" option-label="label" option-value="value" />
                </div>
                <Button type="submit" severity="secondary" :label="t('Fill calendar')" :disabled="working" />
              </form>
              <small v-if="canMark">{{ t('Filling never changes days that are already in the calendar. Then set the holidays below.') }}</small>
              <div class="flex flex-column gap-1 align-items-start">
                <label for="cal-month">{{ t('Month') }}</label>
                <InputText id="cal-month" v-model="month" type="month" />
              </div>
              <p v-if="loading" class="m-0">{{ t('Loading…') }}</p>
              <p v-else-if="days.length === 0" class="m-0">{{ t('No days recorded in this month.') }}</p>
              <template v-else>
                <DataTable :value="days" data-key="work_date">
                  <Column :header="t('Date')"><template #body="{ data }">{{ data.work_date }}<br /><small>{{ weekday(data.work_date) }}</small></template></Column>
                  <Column :header="t('Day type')"><template #body="{ data }"><Select v-model="data.day_type" :aria-label="`${t('Day type')} ${data.work_date}`" :options="dayTypeOptions" option-label="label" option-value="value" :disabled="!canMark" /></template></Column>
                  <Column :header="t('Remarks')"><template #body="{ data }"><InputText v-model="data.remarks" :aria-label="`${t('Remarks')} ${data.work_date}`" maxlength="150" :disabled="!canMark" /></template></Column>
                  <Column :header="t('Trainees marked')"><template #body="{ data }">{{ data.marked }}</template></Column>
                  <Column v-if="canMark"><template #body="{ data }"><Button v-if="data.marked === 0" size="small" variant="text" severity="danger" :label="t('Remove')" :aria-label="`${t('Remove')} ${data.work_date}`" :disabled="working" @click="removeDay(data.work_date)" /></template></Column>
                </DataTable>
                <div v-if="canMark"><Button :label="working ? t('Saving…') : t('Save calendar')" :disabled="working" @click="saveDays" /></div>
              </template>
            </div>
          </TabPanel>

          <TabPanel value="monthly">
            <div class="flex flex-column gap-3">
              <p class="m-0">{{ t('For a paper register: enter only the totals of the month. A month has either daily marks or a total, not both.') }}</p>
              <div class="flex flex-wrap align-items-end gap-3">
                <div class="flex flex-column gap-1">
                  <label for="mon-month">{{ t('Month') }}</label>
                  <InputText id="mon-month" v-model="month" type="month" />
                </div>
                <div class="flex flex-column gap-1">
                  <label for="mon-days">{{ t('Working days in the month') }}</label>
                  <InputText id="mon-days" v-model="monthlyWorkingDays" type="number" min="0" max="31" :disabled="!canMark" />
                </div>
              </div>
              <p v-if="loading" class="m-0">{{ t('Loading…') }}</p>
              <p v-else-if="monthly.length === 0" class="m-0">{{ t('No trainees are enrolled in this batch.') }}</p>
              <template v-else>
                <DataTable :value="monthly" data-key="enrollment_id">
                  <Column :header="t('Trainee')"><template #body="{ data }">{{ data.student_name }}<br /><small>{{ data.student_code }} · {{ data.father_name }}</small></template></Column>
                  <Column :header="t('Days present')">
                    <template #body="{ data }">
                      <span v-if="data.has_daily_marks">{{ t('Marked daily') }}</span>
                      <InputText v-else v-model="data.present" type="number" min="0" max="31" step="0.5" :aria-label="`${t('Days present')} ${data.student_name}`" :disabled="!canMark" />
                    </template>
                  </Column>
                </DataTable>
                <div v-if="canMark"><Button :label="working ? t('Saving…') : t('Save totals')" :disabled="working" @click="saveMonthly" /></div>
              </template>
            </div>
          </TabPanel>

          <TabPanel value="summary">
            <div class="flex flex-column gap-3">
              <div class="flex flex-column gap-1 align-items-start">
                <label for="sum-cycle">{{ t('Exam cycle') }}</label>
                <Select v-model="examCycleId" input-id="sum-cycle" :options="cycleOptions" option-label="label" option-value="value" show-clear :placeholder="t('Usual limit of 80%')" />
              </div>
              <p v-if="loading" class="m-0">{{ t('Loading…') }}</p>
              <template v-else-if="summary">
                <p class="m-0">
                  {{ t('Minimum attendance') }}: {{ summary.min_attendance_pct }}%
                  <template v-if="summary.min_makeup_attendance_pct !== null"> · {{ t('Makeup allowed from') }}: {{ summary.min_makeup_attendance_pct }}%</template>
                </p>
                <DataTable :value="summary.trainees" data-key="enrollment_id">
                  <template #empty>{{ t('No trainees are enrolled in this batch.') }}</template>
                  <Column :header="t('Trainee')"><template #body="{ data }">{{ data.student_name }}<br /><small>{{ data.student_code }} · {{ t(data.enrollment_status) }}</small></template></Column>
                  <Column :header="t('Present / working days')"><template #body="{ data }">{{ data.present_days }} / {{ data.working_days }}<br v-if="data.unmarked_days" /><small v-if="data.unmarked_days">{{ t('{n} days not marked', { n: data.unmarked_days }) }}</small></template></Column>
                  <Column :header="t('Attendance %')"><template #body="{ data }">{{ data.attendance_pct === null ? '—' : `${data.attendance_pct}%` }}<br v-if="data.result === 'OK_WITH_MAKEUP'" /><small v-if="data.result === 'OK_WITH_MAKEUP'">{{ t('With makeup') }}: {{ data.attendance_pct_with_makeup }}%</small></template></Column>
                  <Column :header="t('Result')"><template #body="{ data }"><Tag :value="resultLabels[data.result as AttendanceSummaryRow['result']]" :severity="resultSeverity[data.result as AttendanceSummaryRow['result']]" /></template></Column>
                  <Column v-if="canApproveMakeup">
                    <template #body="{ data }"><Button v-if="data.result === 'MAKEUP_POSSIBLE' && !hasMakeup(data)" size="small" severity="secondary" :label="t('Plan makeup')" @click="openMakeup(data)" /></template>
                  </Column>
                </DataTable>

                <form v-if="makeupFor" class="grid formgrid" novalidate @submit.prevent="saveMakeup">
                  <h3 class="col-12 m-0 mb-2">{{ t('Makeup classes for {name}', { name: makeupFor.student_name }) }}</h3>
                  <div class="field col-12 md:col-3"><label for="mk-days">{{ t('Makeup days *') }}</label><InputText id="mk-days" v-model="makeup.days" type="number" min="0.5" step="0.5" fluid /></div>
                  <div class="field col-12 md:col-3"><label for="mk-from">{{ t('From date') }} *</label><InputText id="mk-from" v-model="makeup.from" type="date" fluid /></div>
                  <div class="field col-12 md:col-3"><label for="mk-to">{{ t('To date') }} *</label><InputText id="mk-to" v-model="makeup.to" type="date" fluid /></div>
                  <div class="field col-12 md:col-3"><label for="mk-remarks">{{ t('Remarks') }}</label><InputText id="mk-remarks" v-model="makeup.remarks" maxlength="255" fluid /></div>
                  <div class="col-12 flex flex-wrap gap-2">
                    <Button type="submit" :label="t('Approve makeup')" :disabled="working" />
                    <Button type="button" severity="secondary" :label="t('Cancel')" @click="makeupFor = null" />
                  </div>
                </form>

                <template v-if="summary.makeups.length > 0">
                  <h3 class="m-0">{{ t('Makeup classes') }}</h3>
                  <DataTable :value="summary.makeups" data-key="id">
                    <Column :header="t('Trainee')"><template #body="{ data }">{{ traineeName(data.enrollment_id) }}</template></Column>
                    <Column :header="t('Exam cycle')"><template #body="{ data }">{{ data.exam_cycle_name }}</template></Column>
                    <Column :header="t('Makeup days')"><template #body="{ data }">{{ Number(data.makeup_days) }} ({{ data.from_date }} – {{ data.to_date }})</template></Column>
                    <Column :header="t('Approved by')"><template #body="{ data }">{{ data.approved_by_name }}</template></Column>
                    <Column :header="t('Status')"><template #body="{ data }"><Tag :value="t(data.status)" severity="info" /></template></Column>
                    <Column v-if="canApproveMakeup">
                      <template #body="{ data }">
                        <div v-if="data.status === 'PLANNED'" class="flex flex-wrap gap-2">
                          <Button size="small" :label="t('Classes done')" :disabled="working" @click="finishMakeup(data, 'COMPLETED')" />
                          <Button size="small" severity="secondary" :label="t('Cancel makeup')" :disabled="working" @click="finishMakeup(data, 'CANCELLED')" />
                        </div>
                      </template>
                    </Column>
                  </DataTable>
                </template>
              </template>
            </div>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </template>
  </section>
</template>
