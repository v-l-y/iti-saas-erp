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
import MultiSelect from 'primevue/multiselect';
import Select from 'primevue/select';
import Tab from 'primevue/tab';
import TabList from 'primevue/tablist';
import TabPanel from 'primevue/tabpanel';
import TabPanels from 'primevue/tabpanels';
import Tabs from 'primevue/tabs';
import Tag from 'primevue/tag';
import { api } from '../api';
import { API_BASE_URL } from '../api/client';
import type { EligibilityList, EligibilityReason, EligibilityRow, EligibilityStatus, ExamCycle, ExamFeePayment, ExamFeeType } from '../api/types';
import { readAsBase64 } from '../api/upload';
import { useClasses } from '../classes';
import FormAlert from '../components/FormAlert.vue';
import { downloadCsv } from '../csv';
import { formatDate, indianToday } from '../format';
import { useAuthStore } from '../stores/auth';

type Row = EligibilityRow & { learning: string; ojt: string; declare: boolean; ticket: string };

const auth = useAuthStore();
const { courseYears, courseYearId, courseYearOptions, loadClasses } = useClasses();
const instituteId = computed(() => auth.activeInstituteId);
const canView = computed(() => instituteId.value !== null && auth.canInInstitute('exam.view', instituteId.value));
const canManage = computed(() => instituteId.value !== null && auth.canInInstitute('exam.manage', instituteId.value));

const cycles = ref<ExamCycle[]>([]);
const cycleId = ref<number | null>(null);
const cycleOptions = computed(() => cycles.value.map((c) => ({ value: c.id, label: c.name })));
const activeTab = ref('eligibility');
const list = ref<EligibilityList | null>(null);
const rows = ref<Row[]>([]);
const selected = ref<Row[]>([]);
const payments = ref<ExamFeePayment[]>([]);
const loading = ref(false);
const working = ref(false);
const error = ref<unknown>(null);
const success = ref('');
/** What the reason typed below the table is for. */
const asking = ref<{ kind: 'reopen' | 'cancelFee'; id: number; title: string } | null>(null);
const reason = ref('');

const blankFee = () => ({ type: 'CBT' as ExamFeeType, channel: 'SIDH_ONLINE', payer: 'ITI', ref: '', date: indianToday(), amount: '', who: [] as number[], proof: null as File | null });
const fee = ref(blankFee());

const statusLabels = computed<Record<EligibilityStatus, string>>(() => ({ ELIGIBLE: t('Eligible'), ELIGIBLE_WITH_MAKEUP: t('Eligible with makeup'), NOT_ELIGIBLE: t('Not eligible') }));
const statusSeverity = { ELIGIBLE: 'success', ELIGIBLE_WITH_MAKEUP: 'success', NOT_ELIGIBLE: 'danger' } as const;
const reasonLabels = computed<Record<EligibilityReason, string>>(() => ({
  ATTENDANCE: t('Attendance is short'),
  DECLARATION: t('Principal’s declaration is needed'),
  FA: t('Formative marks are low'),
  FA_INCOMPLETE: t('Formative marks are not complete'),
  CBT_FEE: t('CBT fee is not paid'),
  PRACTICAL_FEE: t('Practical fee is not paid'),
  LEARNING_HOURS: t('Learning hours are short'),
  OJT_HOURS: t('OJT or project hours are short'),
  PRN: t('No PRN yet'),
  PASSED: t('This year is passed already'),
}));
const reasonText = (reasons: EligibilityReason[]) => reasons.map((r) => reasonLabels.value[r]).join(', ');
const feeTypeOptions = computed(() => [{ value: 'CBT', label: t('CBT fee') }, { value: 'PRACTICAL', label: t('Practical exam fee') }]);
const channelOptions = computed(() => [{ value: 'SIDH_ONLINE', label: t('Online on SIDH') }, { value: 'NIMI_BULK_DEPOSIT', label: t('Deposit in the NIMI account (Government ITI)') }]);
const payerOptions = computed(() => [{ value: 'ITI', label: t('ITI') }, { value: 'TRAINEE', label: t('Trainee') }]);
const optionLabel = (options: { value: string; label: string }[], value: string) => options.find((o) => o.value === value)?.label ?? value;
const unpaid = computed(() => rows.value.filter((r) => !r.reasons.includes('PASSED') && !(fee.value.type === 'CBT' ? r.cbt_fee_paid : r.practical_fee_paid)).map((r) => ({ value: r.enrollment_id, label: `${r.student_name} (${r.student_code})` })));
const feeTotal = computed(() => (Number(fee.value.amount) || 0) * fee.value.who.length);

const toFinalise = computed(() => selected.value.filter((r) => !r.saved?.sidh_uploaded_at));
const toUpload = computed(() => selected.value.filter((r) => r.saved && !r.saved.sidh_uploaded_at && !r.saved.outdated));
const counts = computed(() => ({ total: rows.value.length, eligible: rows.value.filter((r) => r.status !== 'NOT_ELIGIBLE').length }));

function scope(): { org: number; inst: number; year: number; cycle: number } | null {
  if (!auth.activeOrgId || instituteId.value === null || courseYearId.value === null || cycleId.value === null) return null;
  return { org: auth.activeOrgId, inst: instituteId.value, year: courseYearId.value, cycle: cycleId.value };
}

let latest = 0;
async function loadLists(): Promise<void> {
  list.value = null;
  rows.value = [];
  selected.value = [];
  payments.value = [];
  asking.value = null;
  const at = scope();
  const ticket = ++latest;
  if (!at) return;
  loading.value = true;
  try {
    const [eligibility, fees] = await Promise.all([api.getEligibility(at.org, at.inst, at.year, at.cycle), api.listExamFees(at.org, at.inst, at.cycle)]);
    if (ticket !== latest) return;
    list.value = eligibility;
    rows.value = eligibility.trainees.map((r) => ({
      ...r, learning: r.learning_hours === null ? '' : String(r.learning_hours), ojt: r.ojt_hours === null ? '' : String(r.ojt_hours), declare: r.status === 'ELIGIBLE_WITH_MAKEUP', ticket: r.saved?.hall_ticket_number ?? '',
    }));
    payments.value = fees.payments;
    setAmount();
  } catch (err) {
    if (ticket === latest) error.value = err;
  } finally {
    if (ticket === latest) loading.value = false;
  }
}

async function load(): Promise<void> {
  error.value = null;
  success.value = '';
  fee.value = blankFee();
  if (!canView.value) return;
  try {
    const [, masters] = await Promise.all([loadClasses(), api.listExamCycles()]);
    cycles.value = masters.examCycles;
    cycleId.value ??= masters.examCycles[0]?.id ?? null;
    await loadLists();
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
    await loadLists();
    success.value = done;
  } catch (err) {
    error.value = err;
  } finally {
    working.value = false;
  }
}

const hoursOf = (value: string) => (String(value).trim() === '' ? null : Number(value));
const finalise = () => act(async (at) => {
  await api.finaliseEligibility(at.org, at.inst, {
    exam_cycle_id: at.cycle, course_year_id: at.year,
    trainees: toFinalise.value.map((r) => ({ enrollment_id: r.enrollment_id, learning_hours: hoursOf(r.learning), ojt_hours: hoursOf(r.ojt), ...(r.needs_declaration ? { declare_eligible: r.declare } : {}) })),
  });
  return t('Result saved for {n} trainees.', { n: toFinalise.value.length });
});
const markUploaded = () => act(async (at) => {
  const { uploaded } = await api.markEligibilityUploaded(at.org, at.inst, { exam_cycle_id: at.cycle, course_year_id: at.year, enrollment_ids: toUpload.value.map((r) => r.enrollment_id) });
  return t('Marked as uploaded for {n} trainees. Their formative marks are locked now.', { n: uploaded });
});
const saveTicket = (row: Row) => act(async (at) => {
  await api.saveHallTicket(at.org, at.inst, row.saved!.id, row.ticket.trim() || null);
  return t('Hall ticket number saved.');
});

function ask(kind: 'reopen' | 'cancelFee', id: number, title: string): void {
  reason.value = '';
  asking.value = { kind, id, title };
}
const answer = () => act(async (at) => {
  if (reason.value.trim().length < 2) throw new Error(t('Enter a reason.'));
  const { kind, id } = asking.value!;
  if (kind === 'reopen') {
    await api.reopenEligibility(at.org, at.inst, id, reason.value.trim());
    return t('Reopened. The marks can be changed again.');
  }
  await api.cancelExamFee(at.org, at.inst, id, reason.value.trim());
  return t('Fee entry removed.');
});

function setAmount(): void {
  if (fee.value.type === 'CBT') fee.value.amount = list.value?.rules.cbt_fee_per_trainee ? String(list.value.rules.cbt_fee_per_trainee) : '';
}
const recordFee = () => act(async (at) => {
  const f = fee.value;
  if (!f.ref.trim() || !f.date || f.amount === '' || !(Number(f.amount) > 0 || (f.type === 'PRACTICAL' && Number(f.amount) === 0)) || f.who.length === 0) throw new Error(t('Enter the transaction number, date and amount, and choose the trainees.'));
  await api.recordExamFee(at.org, at.inst, {
    exam_cycle_id: at.cycle, fee_type: f.type, payer_type: f.payer, payment_channel: f.channel, sidh_transaction_ref: f.ref.trim(), paid_on: f.date,
    items: f.who.map((enrollment_id) => ({ enrollment_id, amount: Number(f.amount) })), proof: f.proof ? { original_name: f.proof.name, content_base64: await readAsBase64(f.proof) } : null,
  });
  fee.value = blankFee();
  return t('Exam fee recorded.');
});
async function openProof(payment: ExamFeePayment): Promise<void> {
  const at = scope();
  if (!at) return;
  try {
    const { url } = await api.getExamFeeProof(at.org, at.inst, payment.id);
    window.open(`${API_BASE_URL}${url}`, '_blank', 'noopener');
  } catch (err) {
    error.value = err;
  }
}
function chooseProof(event: Event): void {
  fee.value.proof = (event.target as HTMLInputElement).files?.[0] ?? null;
}

/** The figures to copy into SIDH; SIDH publishes no import format, so this is a plain list. */
function downloadList(): void {
  const header = [t('PRN'), t('Student code'), t('Name'), t('Father name'), t('Working days'), t('Days present'), t('Makeup days'), t('Attendance %'), t('Formative marks'), t('Maximum marks'), t('Formative %'), t('Result'), t('Reason'), t('Hall ticket number')];
  const body = rows.value.map((r) => [r.prn, r.student_code, r.student_name, r.father_name, r.working_days, r.present_days, r.makeup_days, r.attendance_pct_with_makeup, r.fa_marks, r.fa_max_marks, r.fa_pct, statusLabels.value[r.status], reasonText(r.reasons), r.saved?.hall_ticket_number]);
  downloadCsv(`eligibility-${courseYears.value.find((y) => y.id === courseYearId.value)?.batch_code ?? ''}.csv`, [header, ...body]);
}

onMounted(() => void load());
watch(() => [auth.activeOrgId, auth.activeInstituteId], () => void load());
watch([courseYearId, cycleId], () => {
  success.value = '';
  error.value = null;
  fee.value = blankFee();
  void loadLists();
});
watch(() => fee.value.type, () => {
  fee.value.who = [];
  fee.value.amount = '';
  setAmount();
});
</script>

<template>
  <section class="flex flex-column gap-3">
    <div>
      <h1 class="m-0">{{ t('Exam eligibility') }}</h1>
      <p class="m-0 mt-1">{{ auth.activeInstitute?.official_name ?? t('No institute selected') }}</p>
    </div>

    <Card v-if="instituteId === null">
      <template #content><p class="m-0">{{ t('Select an institute in the header to see exam eligibility.') }}</p></template>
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
          <p v-else-if="cycles.length === 0" class="m-0">{{ t('No exam cycles yet.') }} {{ t('The platform administrator adds them under Masters.') }}</p>
          <div v-else class="grid formgrid">
            <div class="field col-12 md:col-7 mb-0"><label for="ex-class">{{ t('Batch and year') }}</label><Select v-model="courseYearId" input-id="ex-class" :options="courseYearOptions" option-label="label" option-value="value" fluid /></div>
            <div class="field col-12 md:col-5 mb-0"><label for="ex-cycle">{{ t('Exam cycle') }}</label><Select v-model="cycleId" input-id="ex-cycle" :options="cycleOptions" option-label="label" option-value="value" fluid /></div>
          </div>
        </template>
      </Card>

      <p v-if="loading" class="m-0">{{ t('Loading…') }}</p>
      <Tabs v-else-if="list" v-model:value="activeTab">
        <TabList>
          <Tab value="eligibility">{{ t('Eligibility') }}</Tab>
          <Tab value="fees">{{ t('Exam fee') }}</Tab>
        </TabList>
        <TabPanels>
          <TabPanel value="eligibility">
            <div class="flex flex-column gap-3">
              <p class="m-0">
                {{ t('Attendance') }} ≥ {{ list.rules.min_attendance_pct }}%<template v-if="list.rules.min_makeup_attendance_pct !== null"> ({{ t('with makeup from {n}%', { n: list.rules.min_makeup_attendance_pct }) }})</template>
                · {{ t('Formative marks') }} ≥ {{ list.rules.min_fa_pct }}%
                <template v-if="list.rules.min_learning_hours !== null"> · {{ t('Learning hours') }} ≥ {{ list.rules.min_learning_hours }}</template>
                <template v-if="list.rules.min_ojt_hours !== null"> · {{ t('OJT or project hours') }} ≥ {{ list.rules.min_ojt_hours }}</template>
              </p>
              <div class="flex flex-wrap align-items-center gap-3">
                <strong>{{ t('{eligible} of {total} trainees are eligible', counts) }}</strong>
                <Button v-if="rows.length > 0" size="small" severity="secondary" :label="t('Download list (CSV)')" @click="downloadList" />
              </div>
              <DataTable v-model:selection="selected" :value="rows" data-key="enrollment_id">
                <template #empty>{{ t('No trainees are enrolled in this batch.') }}</template>
                <Column v-if="canManage" selection-mode="multiple" />
                <Column :header="t('Trainee')"><template #body="{ data }">{{ data.student_name }}<br /><small>{{ data.student_code }} · {{ t('PRN') }}: {{ data.prn ?? '—' }}</small></template></Column>
                <Column :header="t('Attendance %')"><template #body="{ data }">{{ data.attendance_pct_with_makeup }}%<br /><small>{{ data.present_days }}<template v-if="data.makeup_days"> + {{ data.makeup_days }}</template> / {{ data.working_days }}</small><template v-if="data.unmarked_days"><br /><small>{{ t('{n} days not marked', { n: data.unmarked_days }) }}</small></template></template></Column>
                <Column :header="t('Formative %')"><template #body="{ data }">{{ data.fa_pct }}%<br /><small>{{ data.fa_marks }} / {{ data.fa_max_marks }}</small></template></Column>
                <Column v-if="list.rules.min_learning_hours !== null" :header="t('Learning hours')"><template #body="{ data }"><InputText v-model="data.learning" type="number" min="0" class="w-6rem" :aria-label="`${t('Learning hours')} ${data.student_name}`" :disabled="!canManage || !!data.saved?.sidh_uploaded_at" /></template></Column>
                <Column v-if="list.rules.min_ojt_hours !== null" :header="t('OJT or project hours')"><template #body="{ data }"><InputText v-model="data.ojt" type="number" min="0" class="w-6rem" :aria-label="`${t('OJT or project hours')} ${data.student_name}`" :disabled="!canManage || !!data.saved?.sidh_uploaded_at" /></template></Column>
                <Column :header="t('Now')">
                  <template #body="{ data }">
                    <div class="flex flex-column gap-1 align-items-start">
                      <Tag :value="statusLabels[data.status as EligibilityStatus]" :severity="statusSeverity[data.status as EligibilityStatus]" />
                      <small v-if="data.reasons.length > 0">{{ reasonText(data.reasons) }}</small>
                      <span v-if="canManage && data.needs_declaration && !data.saved?.sidh_uploaded_at" class="flex align-items-center gap-2">
                        <Checkbox v-model="data.declare" binary :input-id="`declare-${data.enrollment_id}`" /><label :for="`declare-${data.enrollment_id}`">{{ t('I declare this trainee eligible') }}</label>
                      </span>
                    </div>
                  </template>
                </Column>
                <Column :header="t('Saved result')">
                  <template #body="{ data }">
                    <span v-if="!data.saved">{{ t('Not finalised') }}</span>
                    <div v-else class="flex flex-column gap-1 align-items-start">
                      <Tag :value="statusLabels[data.saved.status as EligibilityStatus]" :severity="statusSeverity[data.saved.status as EligibilityStatus]" />
                      <small>{{ data.saved.sidh_uploaded_at ? t('Uploaded to SIDH on {date}', { date: formatDate(data.saved.sidh_uploaded_at) }) : t('Finalised on {date}', { date: formatDate(data.saved.finalised_at) }) }}</small>
                      <Tag v-if="data.saved.outdated" severity="warn" :value="t('Records changed: finalise again')" />
                      <template v-if="canManage && data.saved.sidh_uploaded_at">
                        <span v-if="data.saved.status !== 'NOT_ELIGIBLE'" class="flex gap-2">
                          <InputText v-model="data.ticket" class="w-8rem" maxlength="60" :placeholder="t('Hall ticket number')" :aria-label="`${t('Hall ticket number')} ${data.student_name}`" />
                          <Button size="small" :label="t('Save')" :disabled="working || data.ticket.trim() === (data.saved.hall_ticket_number ?? '')" @click="saveTicket(data)" />
                        </span>
                        <Button v-if="!data.saved.hall_ticket_number" size="small" variant="text" :label="t('Reopen')" :disabled="working" @click="ask('reopen', data.saved.id, t('Reopen the eligibility of {name}', { name: data.student_name }))" />
                      </template>
                      <small v-else-if="data.saved.hall_ticket_number">{{ t('Hall ticket number') }}: {{ data.saved.hall_ticket_number }}</small>
                    </div>
                  </template>
                </Column>
              </DataTable>
              <div v-if="canManage && rows.length > 0" class="flex flex-wrap gap-2">
                <Button :label="t('Finalise selected ({n})', { n: toFinalise.length })" :disabled="working || toFinalise.length === 0" @click="finalise" />
                <Button severity="secondary" :label="t('Mark as uploaded to SIDH ({n})', { n: toUpload.length })" :disabled="working || toUpload.length === 0" @click="markUploaded" />
              </div>
              <small v-if="canManage">{{ t('First finalise, then enter the same figures on SIDH, then mark them as uploaded here. After that the formative marks are locked.') }}</small>
            </div>
          </TabPanel>

          <TabPanel value="fees">
            <div class="flex flex-column gap-3">
              <form v-if="canManage" class="grid formgrid" novalidate @submit.prevent="recordFee">
                <div class="field col-12 md:col-4"><label for="fee-type">{{ t('Fee') }}</label><Select v-model="fee.type" input-id="fee-type" :options="feeTypeOptions" option-label="label" option-value="value" fluid /></div>
                <div class="field col-12 md:col-4"><label for="fee-channel">{{ t('Paid through') }}</label><Select v-model="fee.channel" input-id="fee-channel" :options="channelOptions" option-label="label" option-value="value" fluid /></div>
                <div class="field col-12 md:col-4"><label for="fee-payer">{{ t('Paid by') }}</label><Select v-model="fee.payer" input-id="fee-payer" :options="payerOptions" option-label="label" option-value="value" fluid /></div>
                <div class="field col-12 md:col-4"><label for="fee-ref">{{ t('Transaction number *') }}</label><InputText id="fee-ref" v-model="fee.ref" maxlength="100" fluid /></div>
                <div class="field col-12 md:col-4"><label for="fee-date">{{ t('Payment date *') }}</label><InputText id="fee-date" v-model="fee.date" type="date" :max="indianToday()" fluid /></div>
                <div class="field col-12 md:col-4"><label for="fee-amount">{{ t('Amount per trainee *') }}</label><InputText id="fee-amount" v-model="fee.amount" type="number" min="0" step="0.01" fluid /><small v-if="fee.type === 'PRACTICAL'">{{ t('As in the order of the State Directorate. Enter 0 if it takes no fee.') }}</small></div>
                <div class="field col-12 md:col-8"><label for="fee-who">{{ t('Trainees *') }}</label><MultiSelect v-model="fee.who" input-id="fee-who" :options="unpaid" option-label="label" option-value="value" filter :max-selected-labels="3" :empty-message="t('This fee is recorded for everyone.')" fluid /></div>
                <div class="field col-12 md:col-4"><label for="fee-proof">{{ fee.channel === 'NIMI_BULK_DEPOSIT' ? t('Proof of deposit *') : t('Receipt') }}</label><input id="fee-proof" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" class="block" @change="chooseProof" /></div>
                <div class="col-12 flex flex-wrap align-items-center gap-3"><Button type="submit" :label="working ? t('Saving…') : t('Record fee')" :disabled="working" /><span v-if="feeTotal > 0">{{ t('Total') }}: ₹{{ feeTotal.toFixed(2) }}</span></div>
                <small class="col-12 mt-2">{{ t('This only records a fee already paid for the exam. It does not touch the fee accounts or the cash drawer.') }}</small>
              </form>
              <DataTable :value="payments" data-key="id">
                <template #empty>{{ t('No exam fee is recorded for this exam cycle.') }}</template>
                <Column :header="t('Fee')"><template #body="{ data }">{{ optionLabel(feeTypeOptions, data.fee_type) }}<br /><small>{{ optionLabel(channelOptions, data.payment_channel) }} · {{ optionLabel(payerOptions, data.payer_type) }}</small></template></Column>
                <Column :header="t('Transaction')"><template #body="{ data }">{{ data.sidh_transaction_ref }}<br /><small>{{ data.paid_on }} · {{ data.entered_by_name }}</small></template></Column>
                <Column :header="t('Amount')"><template #body="{ data }">₹{{ data.total_amount }}</template></Column>
                <Column :header="t('Trainees')"><template #body="{ data }">{{ data.items.length }}<br /><small>{{ data.items.map((i: { student_name: string }) => i.student_name).join(', ') }}</small></template></Column>
                <Column>
                  <template #body="{ data }">
                    <div class="flex flex-wrap gap-2">
                      <Button v-if="data.has_proof" size="small" severity="secondary" :label="t('View proof')" @click="openProof(data)" />
                      <Button v-if="canManage" size="small" severity="danger" variant="text" :label="t('Remove entry')" :disabled="working" @click="ask('cancelFee', data.id, t('Remove the fee entry {ref}', { ref: data.sidh_transaction_ref }))" />
                    </div>
                  </template>
                </Column>
              </DataTable>
            </div>
          </TabPanel>
        </TabPanels>
      </Tabs>

      <form v-if="asking" class="flex flex-column gap-2" novalidate @submit.prevent="answer">
        <h3 class="m-0">{{ asking.title }}</h3>
        <label for="ex-reason">{{ t('Reason') }} *</label>
        <InputText id="ex-reason" v-model="reason" maxlength="255" autofocus />
        <div class="flex flex-wrap gap-2">
          <Button type="submit" :label="t('Confirm')" :disabled="working" />
          <Button type="button" severity="secondary" :label="t('Cancel')" @click="asking = null" />
        </div>
      </form>
    </template>
  </section>
</template>
