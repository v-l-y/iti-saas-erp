<script setup lang="ts">
import { vReveal } from '../reveal';
import { t } from '../i18n';
import { matches } from '../search';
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
import type { Admission, AdmissionBody, AdmissionDocument, AdmissionMode, AdmissionPolicy, AdmissionStatus, AdmissionStatusHistory, Batch, District, HorizontalQuota, ReservationCategory, Student, StudentDocument } from '../api/types';
import { mergeById, searchWhileTyping } from '../api/picker';
import FormAlert from '../components/FormAlert.vue';
import { useAuthStore } from '../stores/auth';
import { formatDate } from '../format';

const auth = useAuthStore();

const admissions = ref<Admission[]>([]);
const batches = ref<Batch[]>([]);
const students = ref<Student[]>([]);
const categories = ref<ReservationCategory[]>([]);
const districts = ref<District[]>([]);
const quotas = ref<HorizontalQuota[]>([]);
/** undefined: not loaded. null: no rule of the state of this ITI is entered. */
const policy = ref<AdmissionPolicy | null | undefined>(undefined);
const stateInfo = ref<{ code: string; name: string } | null>(null);
const loading = ref(false);
const error = ref<unknown>(null);
const success = ref('');
const statusFilter = ref('');
const search = ref('');
const shown = computed(() => admissions.value.filter((a) => matches(search.value, a.student_name, a.student_code, a.mobile, a.application_number, a.state_reg_number, a.batch_code, a.trade_name)));

const instituteId = computed(() => auth.activeInstituteId);
const canView = computed(() => instituteId.value !== null && auth.canInInstitute('admission.view', instituteId.value));
const canManage = computed(() => instituteId.value !== null && auth.canInInstitute('admission.manage', instituteId.value));
const canApprove = computed(() => instituteId.value !== null && auth.canInInstitute('admission.approve', instituteId.value));

const statusOptions = [
  { value: '', label: t('All statuses') },
  ...['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED', 'APPROVED', 'REJECTED', 'CANCELLED'].map((s) => ({ value: s, label: t(s.replaceAll('_', ' ')) })),
];
/** ITICAT, its rounds and its pools exist only in Bihar; a value already saved always stays in the list. */
const isBihar = computed(() => stateInfo.value === null || stateInfo.value.code === 'BR');
const choices = (values: string[], current: string) =>
  [...values, ...(values.includes(current) ? [] : [current])].map((value) => ({ value, label: t(value.replaceAll('_', ' ')) }));
const modeOptions = computed(() =>
  choices(['MERIT', ...(isBihar.value ? ['ITICAT'] : []), 'COUNSELLING', 'DIRECTORATE_ENROLLMENT', 'DIRECT', 'MANAGEMENT'], form.value.admission_mode).map((o) =>
    o.value === 'COUNSELLING' && !isBihar.value && policy.value?.counselling_name ? { ...o, label: `${o.label} (${policy.value.counselling_name})` } : o));
const seatPoolOptions = computed(() => choices(['NOT_APPLICABLE', 'DISTRICT', 'OPEN', ...(isBihar.value ? [] : ['STATE', 'OTHER_STATE']), 'DIRECT', 'MANAGEMENT'], form.value.seat_pool));
const roundOptions = computed(() =>
  choices(['NOT_APPLICABLE', ...(isBihar.value ? ['ONLINE'] : ['ROUND_1', 'ROUND_2', 'ROUND_3', 'ROUND_4', 'ROUND_5', 'ROUND_6']), 'MOP_UP', 'SPOT'], form.value.counselling_round));
const quotaOptions = computed(() => quotas.value.map((q) => ({ value: String(q.id), label: q.name })));
const batchOptions = computed(() => batches.value.map((b) => ({ value: String(b.id), label: `${b.batch_code} — ${b.trade_name}` })));
const studentOptions = computed(() => students.value.map((s) => ({ value: String(s.id), label: `${s.full_name} (${s.student_code})` })));
const categoryOptions = computed(() => categories.value.map((c) => ({ value: String(c.id), label: `${c.code} — ${c.name}` })));
const districtOptions = computed(() => districts.value.map((d) => ({ value: String(d.id), label: d.name })));

const enrolled = computed(() => Boolean(admissions.value.find((a) => a.id === detail.value?.id)?.enrollment_id));

const showForm = ref(false);
const editingId = ref<number | null>(null);
const formError = ref<unknown>(null);
const saving = ref(false);
const form = ref({
  student_id: '',
  batch_id: '',
  trainee_type: 'REGULAR' as 'REGULAR' | 'PRIVATE',
  application_date: '',
  admission_mode: 'MERIT' as AdmissionMode,
  iticat_roll_number: '',
  merit_rank: '',
  seat_category_id: '',
  horizontal_quota_id: '',
  seat_pool: 'NOT_APPLICABLE',
  counselling_round: 'NOT_APPLICABLE',
  seat_district_id: '',
  medical_fit_on: '',
  state_reg_number: '',
});
const traineeTypeOptions = [
  { value: 'REGULAR', label: t('Regular') },
  { value: 'PRIVATE', label: t('Private') },
];

const selected = ref<Admission | null>(null);
const detail = ref<Admission | null>(null);
const history = ref<AdmissionStatusHistory[]>([]);
const detailError = ref<unknown>(null);
const detailLoading = ref(false);
const admissionDate = ref('');
const medicalFitOn = ref('');
const medicalCertificateFileId = ref('');
const studentDocuments = ref<StudentDocument[]>([]);
const documentOptions = computed(() =>
  studentDocuments.value.map((d) => ({ value: String(d.file_id), label: `${t(d.doc_type.replaceAll('_', ' '))} — ${d.original_name}` })),
);
const checklist = ref<AdmissionDocument[]>([]);
const documentsPending = computed(() => checklist.value.some((d) => d.required && d.status !== 'VERIFIED'));
const missingReason = ref('');
const remarks = ref('');
const reason = ref('');
const working = ref(false);

function statusSeverity(status: string): 'success' | 'info' | 'warn' | 'danger' | 'secondary' {
  if (status === 'APPROVED') return 'success';
  if (status === 'REJECTED' || status === 'CANCELLED') return 'danger';
  if (status === 'RETURNED') return 'warn';
  if (status === 'DRAFT') return 'secondary';
  return 'info';
}

async function load(): Promise<void> {
  error.value = null;
  if (!auth.activeOrgId || !canView.value || instituteId.value === null) {
    admissions.value = [];
    return;
  }
  loading.value = true;
  try {
    const result = await api.listAdmissions(auth.activeOrgId, instituteId.value, {
      status: statusFilter.value || undefined,
    });
    admissions.value = result.admissions;
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

async function loadOptions(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  const inst = auth.activeInstitute;
  try {
    const [batchResult, studentResult, categoryResult, districtResult] = await Promise.all([
      api.listBatches(auth.activeOrgId, instituteId.value),
      api.listStudents(auth.activeOrgId),
      inst ? api.listReservationCategories(inst.state_id) : Promise.resolve({ categories: [] }),
      inst ? api.listDistricts(inst.state_id) : Promise.resolve({ districts: [] }),
    ]);
    batches.value = batchResult.batches;
    students.value = studentResult.students;
    categories.value = categoryResult.categories;
    districts.value = districtResult.districts;
  } catch {
    // Options are optional; the API still validates the input.
  }
  if (!inst) return;
  try {
    const [rules, quotaResult] = await Promise.all([api.admissionPolicy(inst.state_id), api.listHorizontalQuotas(inst.state_id)]);
    policy.value = rules.policy;
    stateInfo.value = rules.state;
    quotas.value = quotaResult.quotas;
  } catch {
    // The API still applies the rules of the state.
  }
}

const searchStudents = searchWhileTyping(async (q) => {
  if (!auth.activeOrgId) return;
  students.value = mergeById(students.value, (await api.listStudents(auth.activeOrgId, { q })).students);
});

async function toggleCreateForm(): Promise<void> {
  if (showForm.value) {
    showForm.value = false;
    editingId.value = null;
    return;
  }
  await openCreate();
}

async function openCreate(): Promise<void> {
  editingId.value = null;
  formError.value = null;
  form.value = {
    student_id: '',
    batch_id: '',
    trainee_type: 'REGULAR',
    application_date: '',
    admission_mode: 'MERIT',
    iticat_roll_number: '',
    merit_rank: '',
    seat_category_id: '',
    horizontal_quota_id: '',
    seat_pool: 'NOT_APPLICABLE',
    counselling_round: 'NOT_APPLICABLE',
    seat_district_id: '',
    medical_fit_on: '',
    state_reg_number: '',
  };
  await loadOptions();
  showForm.value = true;
}

async function openEdit(): Promise<void> {
  if (!detail.value) return;
  editingId.value = detail.value.id;
  formError.value = null;
  await loadOptions();
  form.value = {
    student_id: String(detail.value.student_id),
    batch_id: String(detail.value.batch_id),
    trainee_type: detail.value.trainee_type,
    application_date: detail.value.application_date.slice(0, 10),
    admission_mode: detail.value.admission_mode,
    iticat_roll_number: detail.value.iticat_roll_number ?? '',
    merit_rank: detail.value.merit_rank !== null ? String(detail.value.merit_rank) : '',
    seat_category_id: String(detail.value.seat_category_id),
    horizontal_quota_id: detail.value.horizontal_quota_id ? String(detail.value.horizontal_quota_id) : '',
    seat_pool: detail.value.seat_pool,
    counselling_round: detail.value.counselling_round,
    seat_district_id: detail.value.seat_district_id ? String(detail.value.seat_district_id) : '',
    medical_fit_on: detail.value.medical_fit_on ?? '',
    state_reg_number: detail.value.state_reg_number ?? '',
  };
  showForm.value = true;
}

async function save(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  formError.value = null;
  const f = form.value;
  if (!f.batch_id || !f.seat_category_id || (editingId.value === null && !f.student_id)) {
    formError.value = new Error(t('Choose a student, batch and seat category.'));
    return;
  }
  saving.value = true;
  try {
    const body: AdmissionBody = {
      student_id: Number(f.student_id),
      batch_id: Number(f.batch_id),
      trainee_type: f.trainee_type,
      admission_mode: f.admission_mode,
      seat_category_id: Number(f.seat_category_id),
      horizontal_quota_id: f.horizontal_quota_id ? Number(f.horizontal_quota_id) : null,
      seat_pool: f.seat_pool as AdmissionBody['seat_pool'],
      counselling_round: f.counselling_round as AdmissionBody['counselling_round'],
      iticat_roll_number: f.iticat_roll_number.trim() || null,
      merit_rank: f.merit_rank.trim() ? Number(f.merit_rank) : null,
      seat_district_id: f.seat_district_id ? Number(f.seat_district_id) : null,
      medical_fit_on: f.medical_fit_on || null,
      state_reg_number: f.state_reg_number.trim() || null,
    };
    if (f.application_date) body.application_date = f.application_date;
    if (editingId.value !== null) {
      const { student_id: _studentId, ...patch } = body;
      await api.updateAdmission(auth.activeOrgId, instituteId.value, editingId.value, patch);
      success.value = t('Admission saved.');
    } else {
      const result = await api.createAdmission(auth.activeOrgId, instituteId.value, body);
      success.value = t('Admission created (ID {id}).', { id: result.admissionId });
    }
    showForm.value = false;
    await load();
    if (selected.value) await openAdmission(selected.value);
  } catch (err) {
    formError.value = err;
  } finally {
    saving.value = false;
  }
}

async function openAdmission(admission: Admission): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  selected.value = admission;
  detail.value = null;
  history.value = [];
  checklist.value = [];
  missingReason.value = '';
  detailError.value = null;
  detailLoading.value = true;
  admissionDate.value = '';
  medicalFitOn.value = '';
  medicalCertificateFileId.value = '';
  studentDocuments.value = [];
  remarks.value = '';
  reason.value = '';
  try {
    const result = await api.getAdmission(auth.activeOrgId, instituteId.value, admission.id);
    detail.value = result.admission;
    history.value = result.statusHistory;
    checklist.value = result.documents;
    if (canApprove.value && ['SUBMITTED', 'UNDER_REVIEW'].includes(result.admission.status)) {
      medicalCertificateFileId.value = result.admission.medical_certificate_file_id
        ? String(result.admission.medical_certificate_file_id)
        : '';
      try {
        const studentResult = await api.getStudent(auth.activeOrgId, result.admission.student_id);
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

async function runAction(action: 'submit' | 'review' | 'approve' | 'reject' | 'return' | 'cancel'): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null || !detail.value) return;
  detailError.value = null;
  if ((action === 'reject' || action === 'cancel') && !reason.value.trim()) {
    detailError.value = new Error(t('Enter a reason.'));
    return;
  }
  if (action === 'return' && !remarks.value.trim()) {
    detailError.value = new Error(t('Enter remarks.'));
    return;
  }
  working.value = true;
  try {
    const id = detail.value.id;
    const orgId = auth.activeOrgId;
    const instId = instituteId.value;
    if (action === 'submit') await api.submitAdmission(orgId, instId, id);
    else if (action === 'review') await api.reviewAdmission(orgId, instId, id);
    else if (action === 'approve') {
      await api.approveAdmission(orgId, instId, id, {
        admission_date: admissionDate.value || undefined,
        medical_fit_on: medicalFitOn.value || undefined,
        medical_certificate_file_id: medicalCertificateFileId.value ? Number(medicalCertificateFileId.value) : null,
        remarks: remarks.value.trim() || undefined,
        missing_documents_reason: (documentsPending.value && missingReason.value.trim()) || undefined,
      });
    } else if (action === 'reject') await api.rejectAdmission(orgId, instId, id, { reason: reason.value.trim() });
    else if (action === 'cancel') await api.cancelAdmission(orgId, instId, id, { reason: reason.value.trim() });
    else await api.returnAdmission(orgId, instId, id, { remarks: remarks.value.trim() });
    success.value = t('Admission updated.');
    await load();
    await openAdmission({ ...detail.value, status: 'SUBMITTED' });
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
    showForm.value = false;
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
        <h1 class="m-0">{{ t('Admissions') }}</h1>
        <p class="m-0 mt-1">{{ auth.activeInstitute?.official_name ?? t('No institute selected') }}</p>
      </div>
      <Button v-if="canManage" :label="showForm ? t('Close form') : t('Add admission')" @click="toggleCreateForm" />
    </div>

    <Card v-if="instituteId === null">
      <template #content>
        <p class="m-0">{{ t('Select an institute in the header to manage admissions.') }}</p>
      </template>
    </Card>

    <Card v-else-if="!canView">
      <template #content>
        <p class="m-0">{{ t('You do not have permission to view admissions for this institute.') }}</p>
      </template>
    </Card>

    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
      <FormAlert :error="error" />

      <Card v-if="showForm && canManage" v-reveal>
        <template #title>{{ editingId === null ? t('Add admission') : t('Edit admission') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <FormAlert :error="formError" />
            <Message v-if="stateInfo && policy === null" severity="info" :closable="false" data-testid="state-hint">{{ t('No admission rules are entered for {state}. Check the prospectus of the state yourself.', { state: stateInfo.name }) }}</Message>
            <Message v-else-if="policy" severity="info" :closable="false" data-testid="state-hint">
              <strong>{{ stateInfo?.name }}</strong><template v-if="policy.authority_name">: {{ policy.authority_name }}</template>
              <div v-if="policy.notes">{{ policy.notes }}</div>
              <div class="text-sm">{{ policy.source_reference }}</div>
            </Message>
            <form class="grid formgrid" novalidate data-testid="admission-form" @submit.prevent="save">
              <div class="field col-12 md:col-4">
                <label for="adm-student">{{ t('Student *') }}</label>
                <Select v-model="form.student_id" input-id="adm-student" filter @filter="searchStudents" :options="studentOptions" option-label="label" option-value="value" :disabled="editingId !== null" :placeholder="t('Select student')" />
              </div>
              <div class="field col-12 md:col-4">
                <label for="adm-batch">{{ t('Batch *') }}</label>
                <Select v-model="form.batch_id" input-id="adm-batch" filter :options="batchOptions" option-label="label" option-value="value" :placeholder="t('Select batch')" />
              </div>
              <div class="field col-12 md:col-4">
                <label for="adm-category">{{ t('Seat category *') }}</label>
                <Select v-model="form.seat_category_id" input-id="adm-category" :options="categoryOptions" option-label="label" option-value="value" :placeholder="t('Select category')" />
              </div>
              <div class="field col-12 md:col-4">
                <label for="adm-mode">{{ t('Admission mode *') }}</label>
                <Select v-model="form.admission_mode" input-id="adm-mode" :options="modeOptions" option-label="label" option-value="value" />
              </div>
              <div class="field col-12 md:col-4">
                <label for="adm-type">{{ t('Trainee type') }}</label>
                <Select v-model="form.trainee_type" input-id="adm-type" :options="traineeTypeOptions" option-label="label" option-value="value" />
              </div>
              <div class="field col-12 md:col-4">
                <label for="adm-date">{{ t('Application date') }}</label>
                <InputText id="adm-date" v-model="form.application_date" type="date" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="adm-pool">{{ t('Seat pool') }}</label>
                <Select v-model="form.seat_pool" input-id="adm-pool" :options="seatPoolOptions" option-label="label" option-value="value" />
              </div>
              <div class="field col-12 md:col-4">
                <label for="adm-round">{{ t('Counselling round') }}</label>
                <Select v-model="form.counselling_round" input-id="adm-round" :options="roundOptions" option-label="label" option-value="value" />
              </div>
              <div v-if="form.seat_pool === 'DISTRICT'" class="field col-12 md:col-4">
                <label for="adm-district">{{ t('Seat district *') }}</label>
                <Select v-model="form.seat_district_id" input-id="adm-district" :options="districtOptions" option-label="label" option-value="value" :placeholder="t('Select district')" />
              </div>
              <div v-if="quotaOptions.length > 0" class="field col-12 md:col-4">
                <label for="adm-quota">{{ t('Quota across categories') }}</label>
                <Select v-model="form.horizontal_quota_id" input-id="adm-quota" :options="quotaOptions" option-label="label" option-value="value" show-clear :placeholder="t('None')" />
              </div>
              <div v-if="isBihar || form.iticat_roll_number" class="field col-12 md:col-4">
                <label for="adm-roll">{{ t('ITICAT roll number') }}</label>
                <InputText id="adm-roll" v-model="form.iticat_roll_number" maxlength="40" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="adm-rank">{{ t('Merit rank') }}</label>
                <InputText id="adm-rank" v-model="form.merit_rank" type="number" min="1" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="adm-reg">{{ t('State registration number') }}</label>
                <InputText id="adm-reg" v-model="form.state_reg_number" maxlength="40" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="adm-medical">{{ t('Medical fitness date') }}</label>
                <InputText id="adm-medical" v-model="form.medical_fit_on" type="date" fluid />
              </div>
              <div class="col-12 flex flex-wrap gap-2">
                <Button type="submit" :label="saving ? t('Saving…') : t('Save admission')" :disabled="saving" />
                <Button type="button" severity="secondary" :label="t('Cancel')" @click="showForm = false" />
              </div>
            </form>
          </div>
        </template>
      </Card>

      <Card>
        <template #title>{{ t('Institute admissions') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <div class="flex flex-wrap gap-3">
              <div class="field m-0">
                <label for="adm-search" class="text-sm">{{ t('Search') }}</label>
                <InputText id="adm-search" v-model="search" :placeholder="t('Name, code, mobile, batch or trade')" class="w-20rem max-w-full" />
              </div>
              <div class="field m-0">
                <label for="adm-filter-status" class="text-sm">{{ t('Status') }}</label>
                <Select :model-value="statusFilter" input-id="adm-filter-status" :options="statusOptions" :placeholder="statusOptions[0]?.label" option-label="label" option-value="value" @update:model-value="(v) => { statusFilter = v; void load(); }" />
              </div>
            </div>
            <p v-if="loading && admissions.length === 0" class="m-0">{{ t('Loading…') }}</p>
            <p v-else-if="admissions.length === 0" class="m-0">{{ t('No admissions found.') }}</p>
            <DataTable v-else :value="shown" paginator :rows="15" :always-show-paginator="false" selectionMode="single" :metaKeySelection="false" @row-select="(e) => openAdmission(e.data)">
              <Column :header="t('Application number')"><template #body="{ data }"><code>{{ data.application_number }}</code></template></Column>
              <Column :header="t('Student')"><template #body="{ data }">{{ data.student_name }} ({{ data.student_code }})</template></Column>
              <Column :header="t('Batch')"><template #body="{ data }">{{ data.batch_code }}<br /><small>{{ data.trade_name }}</small></template></Column>
              <Column :header="t('Mode')"><template #body="{ data }">{{ t(data.admission_mode.replaceAll('_', ' ')) }}</template></Column>
              <Column :header="t('Status')"><template #body="{ data }"><Tag :value="t(data.status.replaceAll('_', ' '))" :severity="statusSeverity(data.status)" /></template></Column>
              <Column :header="t('Enrollment')"><template #body="{ data }">{{ data.enrollment_status ? t(data.enrollment_status) : '—' }}</template></Column>
            </DataTable>
          </div>
        </template>
      </Card>

      <Card v-if="selected" v-reveal="selected.id">
        <template #title>
          <div class="flex flex-wrap align-items-center justify-content-between gap-2">
            <span>{{ t('Admission') }} {{ detail?.application_number ?? selected.application_number }}</span>
            <div class="flex gap-2">
              <Button
                v-if="canManage && detail && ['DRAFT', 'RETURNED'].includes(detail.status)"
                size="small"
                severity="secondary"
                :label="t('Edit admission')"
                @click="openEdit"
              />
              <Button size="small" severity="secondary" :label="t('Close')" @click="selected = null" />
            </div>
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
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Application date') }}:</span> {{ formatDate(detail.application_date) }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Admission date') }}:</span> {{ formatDate(detail.admission_date) }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Admission mode') }}:</span> {{ t(detail.admission_mode.replaceAll('_', ' ')) }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Medical fitness date') }}:</span> {{ formatDate(detail.medical_fit_on) }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Review remarks') }}:</span> {{ detail.review_remarks ?? '—' }}</div>
              </div>

              <template v-if="['DRAFT', 'RETURNED', 'SUBMITTED', 'UNDER_REVIEW'].includes(detail.status)">
                <h3 class="m-0">{{ t('Documents') }}</h3>
                <DataTable :value="checklist" data-testid="document-checklist">
                  <Column :header="t('Document')"><template #body="{ data }">{{ t(data.doc_type) }}</template></Column>
                  <Column :header="t('Needed')"><template #body="{ data }">{{ data.required ? t('Yes') : t('Optional') }}</template></Column>
                  <Column :header="t('Status')">
                    <template #body="{ data }"><Tag :value="t(data.status)" :severity="data.status === 'VERIFIED' ? 'success' : data.required ? 'warn' : 'secondary'" /></template>
                  </Column>
                </DataTable>
                <p v-if="documentsPending" class="m-0 text-sm">{{ t('Upload and verify documents on the Students page.') }}</p>
              </template>

              <div v-if="canManage && ['DRAFT', 'RETURNED'].includes(detail.status)" class="flex flex-wrap gap-2">
                <Button :label="t('Submit admission')" :disabled="working" @click="runAction('submit')" />
              </div>

              <template v-if="detail.status === 'SUBMITTED'">
                <div v-if="canManage" class="flex flex-wrap gap-2">
                  <Button severity="secondary" :label="t('Mark under review')" :disabled="working" @click="runAction('review')" />
                </div>
              </template>

              <div v-if="canApprove && ['SUBMITTED', 'UNDER_REVIEW'].includes(detail.status)" class="grid formgrid">
                <div class="field col-12 md:col-4">
                  <label for="adm-act-date" class="text-sm">{{ t('Admission date') }}</label>
                  <InputText id="adm-act-date" v-model="admissionDate" type="date" fluid />
                </div>
                <div class="field col-12 md:col-4">
                  <label for="adm-act-medical" class="text-sm">{{ t('Medical fitness date') }}</label>
                  <InputText id="adm-act-medical" v-model="medicalFitOn" type="date" fluid />
                </div>
                <div class="field col-12 md:col-4">
                  <label for="adm-act-cert" class="text-sm">{{ t('Medical certificate document') }}</label>
                  <Select
                    v-model="medicalCertificateFileId"
                    input-id="adm-act-cert"
                    :options="documentOptions"
                    option-label="label"
                    option-value="value"
                    show-clear
                    :placeholder="t('No document')"
                  />
                </div>
                <div class="field col-12 md:col-4">
                  <label for="adm-act-remarks" class="text-sm">{{ t('Remarks') }}</label>
                  <InputText id="adm-act-remarks" v-model="remarks" maxlength="500" fluid />
                </div>
                <div v-if="documentsPending" class="field col-12 md:col-4">
                  <label for="adm-act-missing" class="text-sm">{{ t('Reason to approve with documents pending') }}</label>
                  <InputText id="adm-act-missing" v-model="missingReason" maxlength="200" fluid />
                </div>
                <div class="field col-12 md:col-4">
                  <label for="adm-act-reason" class="text-sm">{{ t('Reason') }}</label>
                  <InputText id="adm-act-reason" v-model="reason" maxlength="500" fluid />
                </div>
                <div class="col-12 flex flex-wrap gap-2">
                  <Button :label="t('Approve')" :disabled="working" @click="runAction('approve')" />
                  <Button severity="warn" :label="t('Return')" :disabled="working" @click="runAction('return')" />
                  <Button severity="danger" :label="t('Reject')" :disabled="working" @click="runAction('reject')" />
                </div>
              </div>

              <div v-if="canApprove && detail.status === 'APPROVED' && !enrolled" class="flex flex-wrap align-items-end gap-3">
                <div class="flex flex-column gap-1">
                  <label for="adm-cancel-reason" class="text-sm">{{ t('Reason') }}</label>
                  <InputText id="adm-cancel-reason" v-model="reason" maxlength="500" />
                </div>
                <Button severity="danger" :label="t('Cancel admission and free the seat')" :disabled="working" @click="runAction('cancel')" />
              </div>

              <h3 class="m-0">{{ t('Status history') }}</h3>
              <DataTable :value="history">
                <Column :header="t('From')"><template #body="{ data }">{{ data.from_status ?? '—' }}</template></Column>
                <Column :header="t('To')"><template #body="{ data }">{{ data.to_status }}</template></Column>
                <Column :header="t('Remarks')"><template #body="{ data }">{{ data.remarks ?? '—' }}</template></Column>
                <Column :header="t('Changed at')"><template #body="{ data }">{{ formatDate(data.changed_at) }}</template></Column>
              </DataTable>
            </template>
          </div>
        </template>
      </Card>
    </template>
  </section>
</template>
