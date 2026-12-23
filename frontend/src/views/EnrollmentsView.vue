<script setup lang="ts">
import { vReveal } from '../reveal';
import { t } from '../i18n';
import { matches } from '../search';
import { computed, onMounted, ref, watch } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Checkbox from 'primevue/checkbox';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Select from 'primevue/select';
import Tag from 'primevue/tag';
import { api } from '../api';
import type { Admission, Enrollment, EnrollmentStatus, StudentDocument, TraineeVerification } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import SidhTraineesPanel from '../components/SidhTraineesPanel.vue';
import { useAuthStore } from '../stores/auth';
import { formatDate } from '../format';

const auth = useAuthStore();

const enrollments = ref<Enrollment[]>([]);
const approvedAdmissions = ref<Admission[]>([]);
const loading = ref(false);
const error = ref<unknown>(null);
const success = ref('');
const statusFilter = ref('');
const search = ref('');
const shown = computed(() => enrollments.value.filter((a) => matches(search.value, a.student_name, a.student_code, a.mobile, a.application_number, a.prn, a.batch_code, a.trade_name)));
const warning = ref('');

const instituteId = computed(() => auth.activeInstituteId);
const canView = computed(() => instituteId.value !== null && auth.canInInstitute('admission.view', instituteId.value));
const canManage = computed(() => instituteId.value !== null && auth.canInInstitute('admission.manage', instituteId.value));

const statusOptions = [
  { value: '', label: t('All statuses') },
  ...['PROVISIONAL', 'ACTIVE', 'COMPLETED', 'WITHDRAWN', 'CANCELLED', 'TRANSFERRED_OUT', 'DEACTIVATED'].map((s) => ({ value: s, label: t(s.replaceAll('_', ' ')) })),
];

const showCreate = ref(false);
const createError = ref<unknown>(null);
const creating = ref(false);
const admissionId = ref('');
const courseYear = ref('1');
const courseYearOptions = [
  { value: '1', label: t('Year {n}', { n: 1 }) },
  { value: '2', label: t('Year {n}', { n: 2 }) },
];
const admissionOptions = computed(() =>
  approvedAdmissions.value
    .filter((a) => a.enrollment_id === null)
    .map((a) => ({ value: String(a.id), label: `${a.application_number} — ${a.student_name} (${a.batch_code})` })),
);

const selected = ref<Enrollment | null>(null);
const detail = ref<Enrollment | null>(null);
const verifications = ref<TraineeVerification[]>([]);
const detailError = ref<unknown>(null);
const detailLoading = ref(false);
const working = ref(false);

const verifyMethod = ref('AADHAAR');
const verifyStatus = ref('VERIFIED');
const prnIssued = ref('');
const consentAt = ref('');
const consentFileId = ref('');
const studentDocuments = ref<StudentDocument[]>([]);
const documentOptions = computed(() =>
  studentDocuments.value.map((d) => ({ value: String(d.file_id), label: `${t(d.doc_type.replaceAll('_', ' '))} — ${d.original_name}` })),
);
const nodalMis = ref('');
const nonAadhaarReason = ref('');
const failureReason = ref('');
const withdrawReason = ref('');
const releaseSeat = ref(true);
const transferAdmissionId = ref('');
const transferOrder = ref('');
const transferTargets = ref<{ value: string; label: string }[]>([]);
const methodOptions = ['AADHAAR', 'APAAR', 'NON_AADHAAR'].map((value) => ({ value, label: t(value.replaceAll('_', ' ')) }));
const verifyStatusOptions = ['VERIFIED', 'PENDING', 'FAILED', 'CANCELLED'].map((value) => ({ value, label: t(value) }));

function statusSeverity(status: string): 'success' | 'info' | 'warn' | 'danger' | 'secondary' {
  if (status === 'ACTIVE') return 'success';
  if (status === 'WITHDRAWN' || status === 'CANCELLED' || status === 'TRANSFERRED_OUT') return 'danger';
  if (status === 'DEACTIVATED') return 'warn';
  return 'info';
}

async function load(): Promise<void> {
  error.value = null;
  if (!auth.activeOrgId || !canView.value || instituteId.value === null) {
    enrollments.value = [];
    return;
  }
  loading.value = true;
  try {
    const result = await api.listEnrollments(auth.activeOrgId, instituteId.value, {
      status: statusFilter.value || undefined,
    });
    enrollments.value = result.enrollments;
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

async function openCreate(): Promise<void> {
  showCreate.value = !showCreate.value;
  createError.value = null;
  if (!showCreate.value || !auth.activeOrgId || instituteId.value === null) return;
  admissionId.value = '';
  courseYear.value = '1';
  try {
    const result = await api.listAdmissions(auth.activeOrgId, instituteId.value, { status: 'APPROVED' });
    approvedAdmissions.value = result.admissions;
  } catch (err) {
    createError.value = err;
  }
}

async function create(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  createError.value = null;
  if (!admissionId.value) {
    createError.value = new Error(t('Choose an approved admission.'));
    return;
  }
  creating.value = true;
  try {
    const result = await api.createEnrollment(auth.activeOrgId, instituteId.value, {
      admission_id: Number(admissionId.value),
      current_course_year: courseYear.value === '2' ? 2 : 1,
    });
    warning.value = result.warning ?? '';
    success.value = t('Enrollment created (ID {id}).', { id: result.enrollmentId });
    showCreate.value = false;
    await load();
  } catch (err) {
    createError.value = err;
  } finally {
    creating.value = false;
  }
}

async function openEnrollment(enrollment: Enrollment): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  selected.value = enrollment;
  detail.value = null;
  verifications.value = [];
  detailError.value = null;
  detailLoading.value = true;
  prnIssued.value = '';
  consentAt.value = '';
  consentFileId.value = '';
  studentDocuments.value = [];
  nodalMis.value = '';
  nonAadhaarReason.value = '';
  failureReason.value = '';
  withdrawReason.value = '';
  releaseSeat.value = true;
  transferAdmissionId.value = '';
  transferOrder.value = '';
  transferTargets.value = [];
  try {
    const result = await api.getEnrollment(auth.activeOrgId, instituteId.value, enrollment.id);
    detail.value = result.enrollment;
    // The API keeps the seat once a PRN is issued.
    releaseSeat.value = result.enrollment.prn === null;
    verifications.value = result.verifications;
    if (canManage.value && ['PROVISIONAL', 'ACTIVE'].includes(result.enrollment.status)) {
      await loadTransferTargets(result.enrollment.student_id);
    }
    if (canManage.value && ['PROVISIONAL', 'ACTIVE', 'DEACTIVATED'].includes(result.enrollment.status)) {
      try {
        const studentResult = await api.getStudent(auth.activeOrgId, result.enrollment.student_id);
        studentDocuments.value = studentResult.documents;
      } catch {
        studentDocuments.value = [];
      }
    }
  } catch (err) {
    detailError.value = err;
  } finally {
    detailLoading.value = false;
  }
}

/** Approved admissions of the same student in other institutes where the user can manage admissions. */
async function loadTransferTargets(studentId: number): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  const targets: { value: string; label: string }[] = [];
  const others = auth.institutes.filter(
    (inst) => inst.id !== instituteId.value && auth.canInInstitute('admission.view', inst.id) && auth.canInInstitute('admission.manage', inst.id),
  );
  for (const inst of others) {
    try {
      const result = await api.listAdmissions(auth.activeOrgId, inst.id, { status: 'APPROVED' });
      for (const a of result.admissions) {
        if (a.student_id === studentId && a.enrollment_id === null) {
          targets.push({ value: String(a.id), label: `${a.application_number} — ${inst.official_name} (${a.batch_code})` });
        }
      }
    } catch {
      // The institute may not be visible with the current role; skip it.
    }
  }
  transferTargets.value = targets;
}

async function recordVerification(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null || !detail.value) return;
  detailError.value = null;
  if (verifyStatus.value === 'VERIFIED' && !prnIssued.value.trim()) {
    detailError.value = new Error(t('Enter the issued PRN.'));
    return;
  }
  if (verifyMethod.value === 'NON_AADHAAR' && (!nodalMis.value.trim() || !nonAadhaarReason.value.trim())) {
    detailError.value = new Error(t('Enter the Nodal ITI MIS code and reason.'));
    return;
  }
  working.value = true;
  try {
    await api.recordVerification(auth.activeOrgId, instituteId.value, detail.value.id, {
      method: verifyMethod.value as 'AADHAAR' | 'APAAR' | 'NON_AADHAAR',
      status: verifyStatus.value as 'VERIFIED' | 'PENDING' | 'FAILED' | 'CANCELLED',
      prn_issued: prnIssued.value.trim() || null,
      consent_collected_at: consentAt.value ? new Date(consentAt.value).toISOString() : null,
      consent_file_id: consentFileId.value ? Number(consentFileId.value) : null,
      nodal_iti_mis_code: nodalMis.value.trim() || null,
      non_aadhaar_reason: nonAadhaarReason.value.trim() || null,
      failure_reason: failureReason.value.trim() || null,
    });
    success.value = t('Verification recorded.');
    await load();
    await openEnrollment(detail.value);
  } catch (err) {
    detailError.value = err;
  } finally {
    working.value = false;
  }
}

async function withdraw(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null || !detail.value) return;
  detailError.value = null;
  if (!withdrawReason.value.trim()) {
    detailError.value = new Error(t('Enter a reason.'));
    return;
  }
  working.value = true;
  try {
    await api.withdrawEnrollment(auth.activeOrgId, instituteId.value, detail.value.id, {
      reason: withdrawReason.value.trim(),
      release_seat: releaseSeat.value,
    });
    success.value = t('Enrollment withdrawn.');
    await load();
    await openEnrollment(detail.value);
  } catch (err) {
    detailError.value = err;
  } finally {
    working.value = false;
  }
}

async function transfer(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null || !detail.value) return;
  detailError.value = null;
  if (!transferAdmissionId.value) {
    detailError.value = new Error(t('Choose the target admission.'));
    return;
  }
  working.value = true;
  try {
    await api.transferEnrollment(auth.activeOrgId, instituteId.value, detail.value.id, {
      to_admission_id: Number(transferAdmissionId.value),
      exception_order_reference: transferOrder.value.trim() || null,
    });
    success.value = t('Enrollment transferred.');
    await load();
    await openEnrollment(detail.value);
  } catch (err) {
    detailError.value = err;
  } finally {
    working.value = false;
  }
}

onMounted(() => {
  void load();
});

watch(
  () => [auth.activeOrgId, auth.activeInstituteId],
  () => {
    success.value = '';
    warning.value = '';
    showCreate.value = false;
    selected.value = null;
    detail.value = null;
    statusFilter.value = '';
    search.value = '';
    void load();
  },
);
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('Enrollments') }}</h1>
        <p class="m-0 mt-1">{{ auth.activeInstitute?.official_name ?? t('No institute selected') }}</p>
      </div>
      <Button v-if="canManage" :label="showCreate ? t('Close form') : t('New enrollment')" @click="openCreate" />
    </div>

    <Card v-if="instituteId === null">
      <template #content>
        <p class="m-0">{{ t('Select an institute in the header to manage enrollments.') }}</p>
      </template>
    </Card>

    <Card v-else-if="!canView">
      <template #content>
        <p class="m-0">{{ t('You do not have permission to view enrollments for this institute.') }}</p>
      </template>
    </Card>

    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
      <Message v-if="warning" severity="warn" :closable="false" role="status">{{ t(warning) }}</Message>
      <FormAlert :error="error" />

      <Card v-if="showCreate && canManage">
        <template #title>{{ t('New enrollment') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <FormAlert :error="createError" />
            <p v-if="admissionOptions.length === 0" class="m-0">{{ t('No approved admissions without an enrollment.') }}</p>
            <form v-else class="grid formgrid" novalidate @submit.prevent="create">
              <div class="field col-12 md:col-8">
                <label for="enr-admission">{{ t('Approved admission *') }}</label>
                <Select v-model="admissionId" input-id="enr-admission" filter :options="admissionOptions" option-label="label" option-value="value" :placeholder="t('Select admission')" />
              </div>
              <div class="field col-12 md:col-4">
                <label for="enr-year">{{ t('Course year') }}</label>
                <Select v-model="courseYear" input-id="enr-year" :options="courseYearOptions" option-label="label" option-value="value" />
              </div>
              <div class="col-12 flex flex-wrap gap-2">
                <Button type="submit" :label="creating ? t('Saving…') : t('Create enrollment')" :disabled="creating" />
                <Button type="button" severity="secondary" :label="t('Cancel')" @click="showCreate = false" />
              </div>
            </form>
          </div>
        </template>
      </Card>

      <Card>
        <template #title>{{ t('Institute enrollments') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <div class="flex flex-wrap gap-3">
              <div class="field m-0">
                <label for="enr-search" class="text-sm">{{ t('Search') }}</label>
                <InputText id="enr-search" v-model="search" :placeholder="t('Name, code, mobile, batch or trade')" class="w-20rem max-w-full" />
              </div>
              <div class="field m-0">
                <label for="enr-filter" class="text-sm">{{ t('Status') }}</label>
                <Select :model-value="statusFilter" input-id="enr-filter" :options="statusOptions" :placeholder="statusOptions[0]?.label" option-label="label" option-value="value" @update:model-value="(v) => { statusFilter = v; void load(); }" />
              </div>
            </div>
            <p v-if="loading && enrollments.length === 0" class="m-0">{{ t('Loading…') }}</p>
            <p v-else-if="enrollments.length === 0" class="m-0">{{ t('No enrollments found.') }}</p>
            <DataTable v-else :value="shown" paginator :rows="15" :always-show-paginator="false" selectionMode="single" :metaKeySelection="false" @row-select="(e) => openEnrollment(e.data)">
              <Column :header="t('Student')"><template #body="{ data }">{{ data.student_name }} ({{ data.student_code }})</template></Column>
              <Column :header="t('Batch')"><template #body="{ data }">{{ data.batch_code }}<br /><small>{{ data.trade_name }}</small></template></Column>
              <Column :header="t('Year')"><template #body="{ data }">{{ data.current_course_year }}</template></Column>
              <Column :header="t('PRN')"><template #body="{ data }">{{ data.prn ?? '—' }}</template></Column>
              <Column :header="t('Status')"><template #body="{ data }"><Tag :value="t(data.status.replaceAll('_', ' '))" :severity="statusSeverity(data.status)" /></template></Column>
              <Column :header="t('Fee account')"><template #body="{ data }">{{ data.fee_account_id ?? '—' }}</template></Column>
            </DataTable>
          </div>
        </template>
      </Card>

      <Card v-if="selected" v-reveal="selected.id">
        <template #title>
          <div class="flex flex-wrap align-items-center justify-content-between gap-2">
            <span>{{ t('Enrollment') }} #{{ detail?.id ?? selected.id }}</span>
            <Button size="small" severity="secondary" :label="t('Close')" @click="selected = null" />
          </div>
        </template>
        <template #content>
          <div class="flex flex-column gap-3">
            <FormAlert :error="detailError" />
            <p v-if="detailLoading" class="m-0">{{ t('Loading…') }}</p>
            <template v-else-if="detail">
              <div class="grid">
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Student') }}:</span> {{ detail.student_name }} ({{ detail.student_code }})</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Batch') }}:</span> {{ detail.batch_code }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Status') }}:</span> <Tag :value="t(detail.status.replaceAll('_', ' '))" :severity="statusSeverity(detail.status)" /></div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('PRN') }}:</span> {{ detail.prn ?? '—' }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Enrolled at') }}:</span> {{ formatDate(detail.enrolled_at) }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Ended reason') }}:</span> {{ detail.ended_reason ?? '—' }}</div>
              </div>

              <template v-if="canManage && ['PROVISIONAL', 'ACTIVE', 'DEACTIVATED'].includes(detail.status)">
                <h3 class="m-0">{{ t('SIDH verification') }}</h3>
                <form class="grid formgrid" novalidate @submit.prevent="recordVerification">
                  <div class="field col-12 md:col-4">
                    <label for="ver-method" class="text-sm">{{ t('Method') }}</label>
                    <Select v-model="verifyMethod" input-id="ver-method" :options="methodOptions" option-label="label" option-value="value" />
                  </div>
                  <div class="field col-12 md:col-4">
                    <label for="ver-status" class="text-sm">{{ t('Result') }}</label>
                    <Select v-model="verifyStatus" input-id="ver-status" :options="verifyStatusOptions" option-label="label" option-value="value" />
                  </div>
                  <div class="field col-12 md:col-4">
                    <label for="ver-prn" class="text-sm">{{ t('PRN issued') }}</label>
                    <InputText id="ver-prn" v-model="prnIssued" maxlength="30" fluid />
                  </div>
                  <div v-if="verifyMethod !== 'NON_AADHAAR'" class="field col-12 md:col-4">
                    <label for="ver-consent" class="text-sm">{{ t('Consent collected at') }}</label>
                    <InputText id="ver-consent" v-model="consentAt" type="datetime-local" fluid />
                  </div>
                  <div v-if="verifyMethod !== 'NON_AADHAAR'" class="field col-12 md:col-4">
                    <label for="ver-consent-file" class="text-sm">{{ t('Consent document') }}</label>
                    <Select
                      v-model="consentFileId"
                      input-id="ver-consent-file"
                      :options="documentOptions"
                      option-label="label"
                      option-value="value"
                      show-clear
                      :placeholder="t('No document')"
                    />
                  </div>
                  <template v-else>
                    <div class="field col-12 md:col-4">
                      <label for="ver-nodal" class="text-sm">{{ t('Nodal ITI MIS code') }}</label>
                      <InputText id="ver-nodal" v-model="nodalMis" maxlength="30" fluid />
                    </div>
                    <div class="field col-12 md:col-4">
                      <label for="ver-reason" class="text-sm">{{ t('Non-Aadhaar reason') }}</label>
                      <InputText id="ver-reason" v-model="nonAadhaarReason" maxlength="255" fluid />
                    </div>
                  </template>
                  <div v-if="verifyStatus === 'FAILED'" class="field col-12 md:col-4">
                    <label for="ver-fail" class="text-sm">{{ t('Failure reason') }}</label>
                    <InputText id="ver-fail" v-model="failureReason" maxlength="255" fluid />
                  </div>
                  <div class="col-12">
                    <Button type="submit" :label="working ? t('Saving…') : t('Record verification')" :disabled="working" />
                  </div>
                </form>
              </template>

              <template v-if="canManage && ['PROVISIONAL', 'ACTIVE', 'DEACTIVATED'].includes(detail.status)">
                <h3 class="m-0">{{ t('Withdraw enrollment') }}</h3>
                <form class="grid formgrid" novalidate @submit.prevent="withdraw">
                  <div class="field col-12 md:col-6">
                    <label for="wd-reason" class="text-sm">{{ t('Reason *') }}</label>
                    <InputText id="wd-reason" v-model="withdrawReason" maxlength="255" fluid />
                  </div>
                  <div class="field col-12 md:col-6 flex align-items-center gap-2">
                    <Checkbox v-model="releaseSeat" input-id="wd-release" binary :disabled="detail.prn !== null" />
                    <label for="wd-release">{{ detail.prn === null ? t('Release seat') : t('Release seat (not possible: a PRN was issued)') }}</label>
                  </div>
                  <div class="col-12">
                    <Button type="submit" severity="danger" :label="t('Withdraw')" :disabled="working" />
                  </div>
                </form>
              </template>

              <template v-if="canManage && ['PROVISIONAL', 'ACTIVE'].includes(detail.status)">
                <h3 class="m-0">{{ t('Transfer enrollment') }}</h3>
                <p class="m-0 text-sm">{{ t('Possible up to the 25th week of the training year, with all dues paid.') }}</p>
                <p v-if="transferTargets.length === 0" class="m-0">{{ t('No approved admission in another institute for this student.') }}</p>
                <form v-else class="flex flex-wrap align-items-end gap-2" novalidate @submit.prevent="transfer">
                  <div class="field m-0">
                    <label for="tr-admission" class="text-sm">{{ t('Target approved admission *') }}</label>
                    <Select v-model="transferAdmissionId" input-id="tr-admission" :options="transferTargets" option-label="label" option-value="value" :placeholder="t('Select admission')" />
                  </div>
                  <div class="field m-0">
                    <label for="tr-order" class="text-sm">{{ t('DGT order, only after the last date') }}</label>
                    <InputText id="tr-order" v-model="transferOrder" maxlength="255" />
                  </div>
                  <Button type="submit" severity="secondary" :label="t('Transfer')" :disabled="working" />
                </form>
              </template>

              <h3 class="m-0">{{ t('Verification history') }}</h3>
              <p v-if="verifications.length === 0" class="m-0">{{ t('No verification recorded yet.') }}</p>
              <DataTable v-else :value="verifications">
                <Column :header="t('Attempt')"><template #body="{ data }">{{ data.attempt_no }}</template></Column>
                <Column :header="t('Method')"><template #body="{ data }">{{ t(data.method.replaceAll('_', ' ')) }}</template></Column>
                <Column :header="t('Result')"><template #body="{ data }"><Tag :value="t(data.status)" :severity="data.status === 'VERIFIED' ? 'success' : data.status === 'FAILED' ? 'danger' : 'info'" /><div v-if="data.failure_reason"><small>{{ data.failure_reason }}</small></div></template></Column>
                <Column :header="t('PRN')"><template #body="{ data }">{{ data.prn_issued ?? '—' }}</template></Column>
                <Column :header="t('Date')"><template #body="{ data }">{{ formatDate(data.initiated_at) }}</template></Column>
              </DataTable>
            </template>
          </div>
        </template>
      </Card>

      <SidhTraineesPanel v-if="canManage && auth.activeOrgId && instituteId !== null" :org-id="auth.activeOrgId" :institute-id="instituteId" />
    </template>
  </section>
</template>
