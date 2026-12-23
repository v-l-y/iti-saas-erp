<script setup lang="ts">
import { t } from '../i18n';
import { computed, onMounted, ref, watch } from 'vue';
import Button from 'primevue/button';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Select from 'primevue/select';
import Tag from 'primevue/tag';
import { api } from '../api';
import { API_BASE_URL } from '../api/client';
import type { AttemptResult, Certificate, CertificateStatus, CertificateTrainee, CertificateType } from '../api/types';
import { readAsBase64 } from '../api/upload';
import { formatDate, indianToday } from '../format';
import { useAuthStore } from '../stores/auth';
import FormAlert from './FormAlert.vue';

const props = defineProps<{ instituteId: number; courseYearId: number }>();
const auth = useAuthStore();
const canManage = computed(() => auth.canInInstitute('exam.manage', props.instituteId));
const canComplete = computed(() => auth.canInInstitute('admission.approve', props.instituteId));

const trainees = ref<CertificateTrainee[]>([]);
const selected = ref<CertificateTrainee[]>([]);
const loading = ref(false);
const working = ref(false);
const error = ref<unknown>(null);
const success = ref('');

type Step = 'add' | 'receive' | 'handOver' | 'cancel';
const step = ref<{ kind: Step; trainee: CertificateTrainee; certificate: Certificate | null } | null>(null);
const blank = () => ({ type: 'MARKSHEET' as CertificateType, year: 1, number: '', issued: '', received: indianToday(), to: '', relation: '', on: indianToday(), reason: '', file: null as File | null });
const form = ref(blank());

const typeLabels = computed<Record<CertificateType, string>>(() => ({
  MARKSHEET: t('Marksheet'), PROVISIONAL_NTC: t('Provisional NTC'), NTC: t('NTC'), TC: t('Transfer certificate'), CHARACTER: t('Character certificate'), BONAFIDE: t('Bonafide certificate'), MIGRATION: t('Migration certificate'),
}));
const typeOptions = computed(() => (Object.keys(typeLabels.value) as CertificateType[]).map((value) => ({ value, label: typeLabels.value[value] })));
const fromBoard = computed(() => ['MARKSHEET', 'PROVISIONAL_NTC', 'NTC'].includes(form.value.type));
const statusLabels = computed<Record<CertificateStatus, string>>(() => ({ DRAFT: t('Awaited'), RECEIVED: t('Received at the ITI'), ISSUED: t('Issued'), HANDED_OVER: t('Handed over'), CANCELLED: t('Cancelled') }));
const statusSeverity = { DRAFT: 'info', RECEIVED: 'warn', ISSUED: 'warn', HANDED_OVER: 'success', CANCELLED: 'secondary' } as const;
const resultLabels = computed<Record<AttemptResult, string>>(() => ({ PENDING: t('Result awaited'), PASS: t('Pass'), FAIL: t('Fail'), ABSENT: t('Absent'), WITHHELD: t('Withheld') }));
const problemLabels = computed<Record<string, string>>(() => ({ RESULT_NOT_DECLARED: t('result not declared'), ITI_MARKS_MISSING: t('OJT or project marks missing'), NOT_PASSED: t('not passed') }));
const yearOptions = computed(() => (step.value?.trainee.years ?? []).map((y) => ({ value: y.course_year, label: t('Year {n}', { n: y.course_year }) })));
const typeText = (c: Certificate) => `${typeLabels.value[c.certificate_type]}${c.course_year ? ` · ${t('Year {n}', { n: c.course_year })}` : ''}`;
const stepTitle = computed(() => {
  if (!step.value) return '';
  const name = step.value.trainee.student_name;
  if (step.value.kind === 'add') return t('New certificate for {name}', { name });
  const paper = typeText(step.value.certificate!);
  if (step.value.kind === 'receive') return t('{paper} of {name} has arrived', { paper, name });
  return step.value.kind === 'handOver' ? t('Hand over {paper} of {name}', { paper, name }) : t('Cancel {paper} of {name}', { paper, name });
});

let latest = 0;
async function load(): Promise<void> {
  const ticket = ++latest;
  step.value = null;
  selected.value = [];
  if (!auth.activeOrgId) return;
  loading.value = true;
  try {
    const result = await api.listCertificates(auth.activeOrgId, props.instituteId, props.courseYearId);
    if (ticket === latest) trainees.value = result.trainees;
  } catch (err) {
    if (ticket === latest) error.value = err;
  } finally {
    if (ticket === latest) loading.value = false;
  }
}

async function act(run: (org: number) => Promise<string>): Promise<void> {
  if (!auth.activeOrgId) return;
  error.value = null;
  success.value = '';
  working.value = true;
  try {
    const done = await run(auth.activeOrgId);
    await load();
    success.value = done;
  } catch (err) {
    error.value = err;
  } finally {
    working.value = false;
  }
}

function open(kind: Step, trainee: CertificateTrainee, certificate: Certificate | null = null): void {
  form.value = { ...blank(), to: kind === 'handOver' ? trainee.student_name : '' };
  step.value = { kind, trainee, certificate };
}
const submit = () => act(async (org) => {
  const { kind, trainee, certificate } = step.value!;
  const f = form.value;
  const file = f.file ? { original_name: f.file.name, content_base64: await readAsBase64(f.file) } : null;
  if (kind === 'add') {
    const { certificate_number } = await api.addCertificate(org, props.instituteId, {
      enrollment_id: trainee.enrollment_id, certificate_type: f.type, ...(f.type === 'MARKSHEET' ? { course_year: f.year } : {}), file,
      ...(fromBoard.value ? { certificate_number: f.number.trim() || null, issue_date: f.issued || null, received_at: f.issued ? f.received : null } : {}),
    });
    return certificate_number ? t('Recorded with number {number}.', { number: certificate_number }) : t('Recorded as awaited.');
  }
  if (kind === 'receive') {
    if (!f.number.trim() || !f.issued) throw new Error(t('Enter the number and the issue date.'));
    await api.receiveCertificate(org, props.instituteId, certificate!.id, { certificate_number: f.number.trim(), issue_date: f.issued, received_at: f.received, file });
    return t('Certificate received.');
  }
  if (kind === 'handOver') {
    if (f.to.trim().length < 2) throw new Error(t('Enter who received the certificate.'));
    await api.handOverCertificate(org, props.instituteId, certificate!.id, { handed_over_to: f.to.trim(), handed_over_relation: f.relation.trim() || null, handed_over_on: f.on });
    return t('Certificate handed over.');
  }
  if (f.reason.trim().length < 2) throw new Error(t('Enter a reason.'));
  await api.cancelCertificate(org, props.instituteId, certificate!.id, f.reason.trim());
  return t('Certificate cancelled.');
});
const complete = () => act(async (org) => {
  const { completed } = await api.completeEnrollments(org, props.instituteId, selected.value.map((r) => r.enrollment_id));
  return t('Training completed for {n} trainees.', { n: completed });
});
async function openFile(certificate: Certificate): Promise<void> {
  try {
    const { url } = await api.getCertificateFile(auth.activeOrgId!, props.instituteId, certificate.id);
    window.open(`${API_BASE_URL}${url}`, '_blank', 'noopener');
  } catch (err) {
    error.value = err;
  }
}
function chooseFile(event: Event): void {
  form.value.file = (event.target as HTMLInputElement).files?.[0] ?? null;
}

onMounted(() => void load());
watch(() => [props.instituteId, props.courseYearId], () => {
  error.value = null;
  success.value = '';
  trainees.value = [];
  void load();
});
</script>

<template>
  <div class="flex flex-column gap-3">
    <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
    <FormAlert :error="error" />
    <p v-if="loading && trainees.length === 0" class="m-0">{{ t('Loading…') }}</p>
    <DataTable v-else v-model:selection="selected" :value="trainees" data-key="enrollment_id">
      <template #empty>{{ t('No trainees are enrolled in this batch.') }}</template>
      <Column v-if="canComplete" selection-mode="multiple" />
      <Column :header="t('Trainee')"><template #body="{ data }">{{ data.student_name }}<br /><small>{{ data.student_code }} · {{ t('PRN') }}: {{ data.prn ?? '—' }} · {{ t(data.enrollment_status.replaceAll('_', ' ')) }}</small></template></Column>
      <Column :header="t('Result')">
        <template #body="{ data }">
          <div v-for="y in data.years" :key="y.course_year">{{ t('Year {n}', { n: y.course_year }) }}: {{ y.promoted_with_back ? t('Promoted with back') : y.result ? resultLabels[y.result as AttemptResult] : '—' }}<template v-if="y.percentage !== null"> ({{ y.percentage }}%)</template></div>
          <small>{{ data.ntc_problem ? t('NTC not possible yet: {reason}', { reason: problemLabels[data.ntc_problem] ?? data.ntc_problem }) : t('NTC possible') }}</small>
        </template>
      </Column>
      <Column :header="t('Certificates')">
        <template #body="{ data }">
          <div class="flex flex-column gap-2">
            <div v-for="c in data.certificates" :key="c.id" class="flex flex-wrap align-items-center gap-2">
              <span>{{ typeText(c) }}<template v-if="c.certificate_number"> · {{ c.certificate_number }}</template></span>
              <Tag :value="statusLabels[c.status as CertificateStatus]" :severity="statusSeverity[c.status as CertificateStatus]" />
              <small v-if="c.status === 'HANDED_OVER'">{{ c.handed_over_to }}<template v-if="c.handed_over_relation"> ({{ c.handed_over_relation }})</template>, {{ formatDate(c.handed_over_at) }}</small>
              <small v-else-if="c.status === 'CANCELLED'">{{ c.cancel_reason }}</small>
              <Button v-if="c.has_file" size="small" variant="text" :label="t('View file')" @click="openFile(c)" />
              <template v-if="canManage">
                <Button v-if="c.status === 'DRAFT'" size="small" :label="t('Received')" :disabled="working" @click="open('receive', data, c)" />
                <Button v-if="c.status === 'RECEIVED' || c.status === 'ISSUED'" size="small" :label="t('Hand over')" :disabled="working" @click="open('handOver', data, c)" />
                <Button v-if="c.status !== 'CANCELLED'" size="small" variant="text" severity="danger" :label="t('Cancel')" :aria-label="`${t('Cancel')} ${typeText(c)} ${data.student_name}`" :disabled="working" @click="open('cancel', data, c)" />
              </template>
            </div>
            <div v-if="canManage"><Button size="small" severity="secondary" :label="t('Add certificate')" :aria-label="`${t('Add certificate')} ${data.student_name}`" :disabled="working" @click="open('add', data)" /></div>
          </div>
        </template>
      </Column>
    </DataTable>
    <div v-if="canComplete && trainees.length > 0" class="flex flex-column gap-2 align-items-start">
      <Button severity="secondary" :label="t('Mark training as completed ({n})', { n: selected.length })" :disabled="working || selected.length === 0" @click="complete" />
      <small>{{ t('Only after the last day of the course. The trainee can still sit the exam and get certificates.') }}</small>
    </div>

    <form v-if="step" class="grid formgrid" novalidate @submit.prevent="submit">
      <h3 class="col-12 m-0 mb-2">{{ stepTitle }}</h3>
      <template v-if="step.kind === 'add'">
        <div class="field col-12 md:col-4"><label for="ct-type">{{ t('Certificate *') }}</label><Select v-model="form.type" input-id="ct-type" :options="typeOptions" option-label="label" option-value="value" fluid /></div>
        <div v-if="form.type === 'MARKSHEET'" class="field col-12 md:col-4"><label for="ct-year">{{ t('Course year') }}</label><Select v-model="form.year" input-id="ct-year" :options="yearOptions" option-label="label" option-value="value" fluid /></div>
        <small v-if="fromBoard" class="col-12 mb-2">{{ t('Leave the number and date empty while the paper is awaited from DGT or the SCVT.') }}</small>
        <small v-else class="col-12 mb-2">{{ t('The ITI writes this paper itself; it gets the next number of the institute.') }}</small>
      </template>
      <template v-if="step.kind === 'receive' || (step.kind === 'add' && fromBoard)">
        <div class="field col-12 md:col-4"><label for="ct-number">{{ t('Certificate number') }}</label><InputText id="ct-number" v-model="form.number" maxlength="80" fluid /></div>
        <div class="field col-12 md:col-4"><label for="ct-issued">{{ t('Issue date') }}</label><InputText id="ct-issued" v-model="form.issued" type="date" :max="indianToday()" fluid /></div>
        <div class="field col-12 md:col-4"><label for="ct-received">{{ t('Received on') }}</label><InputText id="ct-received" v-model="form.received" type="date" :max="indianToday()" fluid /></div>
      </template>
      <div v-if="step.kind === 'add' || step.kind === 'receive'" class="field col-12"><label for="ct-file">{{ t('Scan (PDF or photo)') }}</label><input id="ct-file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" class="block" @change="chooseFile" /></div>
      <template v-if="step.kind === 'handOver'">
        <div class="field col-12 md:col-4"><label for="ct-to">{{ t('Received by *') }}</label><InputText id="ct-to" v-model="form.to" maxlength="150" fluid /></div>
        <div class="field col-12 md:col-4"><label for="ct-relation">{{ t('Relation to the trainee') }}</label><InputText id="ct-relation" v-model="form.relation" maxlength="40" fluid /></div>
        <div class="field col-12 md:col-4"><label for="ct-on">{{ t('Date') }}</label><InputText id="ct-on" v-model="form.on" type="date" :max="indianToday()" fluid /></div>
      </template>
      <div v-if="step.kind === 'cancel'" class="field col-12"><label for="ct-reason">{{ t('Reason *') }}</label><InputText id="ct-reason" v-model="form.reason" maxlength="255" fluid /></div>
      <div class="col-12 flex flex-wrap gap-2">
        <Button type="submit" :label="working ? t('Saving…') : t('Confirm')" :disabled="working" />
        <Button type="button" severity="secondary" :label="t('Close')" @click="step = null" />
      </div>
    </form>
  </div>
</template>
