<script setup lang="ts">
import { vReveal } from '../reveal';
import { t } from '../i18n';
import { computed, onMounted, ref, watch } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Checkbox from 'primevue/checkbox';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Dialog from 'primevue/dialog';
import FileUpload from 'primevue/fileupload';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Select from 'primevue/select';
import Tag from 'primevue/tag';
import { api } from '../api';
import { API_BASE_URL } from '../api/client';
import type { District, DocType, Gender, PwdCategory, Qualification, ReservationCategory, State, Student, StudentBody, StudentDocument, StudentQualification, TenthSubjects } from '../api/types';
import { readAsBase64 } from '../api/upload';
import FormAlert from '../components/FormAlert.vue';
import ListPager from '../components/ListPager.vue';
import QualificationsPanel from '../components/QualificationsPanel.vue';
import { useAuthStore } from '../stores/auth';
import { downloadText } from '../csv';
import { formatDate } from '../format';

const auth = useAuthStore();

const PAGE_SIZE = 25;
const students = ref<Student[]>([]);
const total = ref(0);
const offset = ref(0);
const loading = ref(false);
const error = ref<unknown>(null);
const success = ref('');
const search = ref('');

const states = ref<State[]>([]);
const districts = ref<District[]>([]);
const categories = ref<ReservationCategory[]>([]);

const instituteId = computed(() => auth.activeInstituteId);
const canView = computed(() =>
  instituteId.value === null
    ? auth.canAnywhere('admission.view')
    : auth.canInInstitute('admission.view', instituteId.value),
);
const canManage = computed(
  () => instituteId.value !== null && auth.canInInstitute('admission.manage', instituteId.value),
);

const showForm = ref(false);
const editingId = ref<number | null>(null);
const formError = ref<unknown>(null);
const saving = ref(false);
function emptyForm() {
  return {
    student_code: '',
    full_name: '',
    father_name: '',
    mother_name: '',
    date_of_birth: '',
    gender: 'MALE' as Gender,
    sidh_highest_qualification: '10TH' as Qualification,
    tenth_subjects: '' as TenthSubjects | '',
    domicile_state_id: '',
    mobile: '',
    email: '',
    reservation_category_id: '',
    state_id: '',
    district_id: '',
    village_city: '',
    address_line: '',
    pin_code: '',
    aadhaar_last4: '',
    apaar_id: '',
    apaar_consent_on: '',
    full_name_hi: '',
    guardian_name: '',
    guardian_relation: '',
    is_ews: false,
    is_pwd: false,
    pwd_category: '' as PwdCategory | '',
  };
}
const form = ref(emptyForm());

const genderOptions = [
  { value: 'MALE', label: t('MALE') },
  { value: 'FEMALE', label: t('FEMALE') },
  { value: 'OTHERS', label: t('OTHERS') },
];
const qualificationOptions = [
  { value: '8TH', label: t('Class 8') },
  { value: '10TH', label: t('Class 10') },
  { value: '12TH', label: t('Class 12') },
  { value: 'DIPLOMA', label: t('Diploma') },
  { value: 'GRADUATE_AND_ABOVE', label: t('Graduate and above') },
];
const tenthOptions: { value: TenthSubjects; label: string }[] = [
  { value: 'SCIENCE_MATHS', label: t('Science and Mathematics') },
  { value: 'VOCATIONAL', label: t('Vocational subject') },
  { value: 'OTHER', label: t('Other subjects') },
];
const pwdOptions = ['BLIND', 'DEAF', 'MOTOR_DISABILITY', 'MENTAL_DISABILITY'].map((value) => ({ value, label: t(value.replaceAll('_', ' ')) }));
// The form holds ids as text, so the options do too: a select shows nothing when the types differ.
const stateOptions = computed(() => states.value.map((s) => ({ value: String(s.id), label: s.name })));
const districtOptions = computed(() => districts.value.map((d) => ({ value: String(d.id), label: d.name })));
const categoryOptions = computed(() => categories.value.map((c) => ({ value: String(c.id), label: `${c.code} — ${c.name}` })));

const selected = ref<Student | null>(null);
const detail = ref<Student | null>(null);
const documents = ref<StudentDocument[]>([]);
const qualifications = ref<StudentQualification[]>([]);
const photoUrl = ref<string | null>(null);
const detailError = ref<unknown>(null);
const detailLoading = ref(false);
const docType = ref<DocType>('AADHAAR');
const docFile = ref<File | null>(null);
const docUploading = ref(false);
const docTypes: DocType[] = ['PHOTO', 'SIGNATURE', 'AADHAAR', 'CASTE', 'INCOME', 'RESIDENCE', 'EWS', 'PWD', 'MARKSHEET', 'TC', 'MIGRATION', 'OTHER'];
const docTypeOptions = docTypes.map((value) => ({ value, label: t(value) }));

async function load(from = offset.value): Promise<void> {
  error.value = null;
  if (!auth.activeOrgId || !canView.value) {
    students.value = [];
    return;
  }
  loading.value = true;
  try {
    const result = await api.listStudents(auth.activeOrgId, {
      q: search.value.trim() || undefined,
      institute_id: instituteId.value ?? undefined,
      limit: PAGE_SIZE,
      offset: from || undefined,
    });
    students.value = result.students;
    // The last row of the last page is gone (paid, or closed): show the page before it.
    if (from > 0 && result.students.length === 0) return await load(Math.max(0, from - PAGE_SIZE));
    total.value = result.total;
    offset.value = from;
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

async function loadDistricts(stateId: string): Promise<void> {
  districts.value = [];
  if (!stateId) return;
  try {
    const result = await api.listDistricts(Number(stateId));
    districts.value = result.districts;
  } catch {
    districts.value = [];
  }
}

async function loadCategories(stateId: string): Promise<void> {
  if (!stateId) {
    categories.value = [];
    return;
  }
  try {
    const result = await api.listReservationCategories(Number(stateId));
    categories.value = result.categories;
  } catch {
    categories.value = [];
  }
}

async function onStateChange(): Promise<void> {
  form.value.district_id = '';
  form.value.reservation_category_id = '';
  await Promise.all([loadDistricts(form.value.state_id), loadCategories(form.value.state_id)]);
}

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
  form.value = emptyForm();
  const inst = auth.activeInstitute;
  if (inst) {
    form.value.state_id = String(inst.state_id);
    form.value.district_id = String(inst.district_id);
    form.value.village_city = inst.village_city;
    await Promise.all([loadDistricts(form.value.state_id), loadCategories(form.value.state_id)]);
  } else {
    districts.value = [];
    categories.value = [];
  }
  showForm.value = true;
}

async function openEdit(): Promise<void> {
  if (!auth.activeOrgId || !selected.value) return;
  formError.value = null;
  try {
    const result = await api.getStudent(auth.activeOrgId, selected.value.id);
    const s = result.student;
    editingId.value = s.id;
    form.value = {
      student_code: s.student_code,
      full_name: s.full_name,
      father_name: s.father_name,
      mother_name: s.mother_name,
      date_of_birth: s.date_of_birth.slice(0, 10),
      gender: s.gender,
      sidh_highest_qualification: s.sidh_highest_qualification,
      tenth_subjects: s.tenth_subjects ?? '',
      domicile_state_id: s.domicile_state_id ? String(s.domicile_state_id) : '',
      mobile: s.mobile,
      email: s.email ?? '',
      reservation_category_id: String(s.reservation_category_id),
      state_id: String(s.state_id),
      district_id: String(s.district_id),
      village_city: s.village_city,
      address_line: s.address_line ?? '',
      pin_code: s.pin_code ?? '',
      aadhaar_last4: s.aadhaar_last4 ?? '',
      apaar_id: s.apaar_id ?? '',
      apaar_consent_on: s.apaar_consent_at?.slice(0, 10) ?? '',
      full_name_hi: s.full_name_hi ?? '',
      guardian_name: s.guardian_name ?? '',
      guardian_relation: s.guardian_relation ?? '',
      is_ews: Boolean(s.is_ews),
      is_pwd: Boolean(s.is_pwd),
      pwd_category: (s.pwd_category ?? '') as PwdCategory | '',
    };
    await Promise.all([loadDistricts(form.value.state_id), loadCategories(form.value.state_id)]);
    showForm.value = true;
  } catch (err) {
    formError.value = err;
  }
}

async function save(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  formError.value = null;
  const f = form.value;
  if (!f.full_name.trim() || !f.father_name.trim() || !f.mother_name.trim() || !f.date_of_birth || !f.mobile.trim()
    || !f.state_id || !f.district_id || !f.village_city.trim() || !f.address_line.trim() || !f.pin_code.trim()
    || !f.reservation_category_id) {
    formError.value = new Error(t('Fill all required student fields.'));
    return;
  }
  if (f.is_pwd && !f.pwd_category) {
    formError.value = new Error(t('Choose a PwD category.'));
    return;
  }
  saving.value = true;
  try {
    const body: StudentBody = {
      home_institute_id: instituteId.value,
      full_name: f.full_name.trim(),
      father_name: f.father_name.trim(),
      mother_name: f.mother_name.trim(),
      date_of_birth: f.date_of_birth,
      gender: f.gender,
      reservation_category_id: Number(f.reservation_category_id),
      is_ews: f.is_ews,
      is_pwd: f.is_pwd,
      pwd_category: f.is_pwd ? (f.pwd_category as PwdCategory) : null,
      sidh_highest_qualification: f.sidh_highest_qualification,
      tenth_subjects: f.tenth_subjects || null,
      domicile_state_id: f.domicile_state_id ? Number(f.domicile_state_id) : null,
      mobile: f.mobile.trim(),
      email: f.email.trim() || null,
      address_line: f.address_line.trim(),
      village_city: f.village_city.trim(),
      district_id: Number(f.district_id),
      state_id: Number(f.state_id),
      pin_code: f.pin_code.trim(),
      aadhaar_last4: f.aadhaar_last4.trim() || null,
      apaar_id: f.apaar_id.trim() || null,
      apaar_consent_at: f.apaar_consent_on || null,
      full_name_hi: f.full_name_hi.trim() || null,
      guardian_name: f.guardian_name.trim() || null,
      guardian_relation: f.guardian_relation.trim() || null,
    };
    if (f.student_code.trim()) body.student_code = f.student_code.trim();
    if (editingId.value !== null) {
      // The update API refuses home_institute_id and student_code; send the editable fields only.
      const { home_institute_id: _home, student_code: _code, ...patch } = body;
      await api.updateStudent(auth.activeOrgId, editingId.value, patch);
      success.value = t('Student saved.');
    } else {
      const result = await api.createStudent(auth.activeOrgId, body);
      success.value = t('Student created: {code}', { code: result.studentCode });
    }
    showForm.value = false;
    await load();
    if (editingId.value !== null && selected.value) await openStudent(selected.value);
  } catch (err) {
    formError.value = err;
  } finally {
    saving.value = false;
  }
}

async function qualificationsChanged(message: string): Promise<void> {
  success.value = message;
  if (selected.value) await openStudent(selected.value);
}

async function openStudent(student: Student): Promise<void> {
  if (!auth.activeOrgId) return;
  selected.value = student;
  // Reading the same student again keeps the card on the screen.
  if (detail.value?.id !== student.id) detail.value = null;
  detailError.value = null;
  detailLoading.value = true;
  try {
    const result = await api.getStudent(auth.activeOrgId, student.id);
    detail.value = result.student;
    documents.value = result.documents;
    qualifications.value = result.qualifications;
    photoUrl.value = result.photo_url && `${API_BASE_URL}${result.photo_url}`;
  } catch (err) {
    detailError.value = err;
  } finally {
    detailLoading.value = false;
  }
}

/** A person asks for a copy of their data: one file with every record about them. */
async function exportData(): Promise<void> {
  if (!auth.activeOrgId || !selected.value) return;
  detailError.value = null;
  try {
    const data = await api.exportStudent(auth.activeOrgId, selected.value.id);
    downloadText(`${selected.value.student_code}.json`, JSON.stringify(data, null, 2), 'application/json');
  } catch (err) {
    detailError.value = err;
  }
}

const canErase = computed(() => auth.canOrg('org.manage'));
const eraseOpen = ref(false);
const eraseReason = ref('');
const eraseError = ref<unknown>(null);
const erasing = ref(false);

function askErase(): void {
  eraseReason.value = '';
  eraseError.value = null;
  eraseOpen.value = true;
}

async function eraseData(): Promise<void> {
  if (!auth.activeOrgId || !selected.value) return;
  if (eraseReason.value.trim().length < 5) {
    eraseError.value = new Error(t('Write the reason (at least 5 letters).'));
    return;
  }
  erasing.value = true;
  eraseError.value = null;
  try {
    await api.eraseStudent(auth.activeOrgId, selected.value.id, eraseReason.value.trim());
    eraseOpen.value = false;
    success.value = t('The personal data was erased.');
    selected.value = null;
    await load();
  } catch (err) {
    eraseError.value = err;
  } finally {
    erasing.value = false;
  }
}

function onFileSelect(event: { files: File[] }): void {
  docFile.value = event.files?.[0] ?? null;
}

async function uploadDocument(): Promise<void> {
  if (!auth.activeOrgId || !selected.value) return;
  detailError.value = null;
  if (!docFile.value) {
    detailError.value = new Error(t('Choose a file to upload.'));
    return;
  }
  docUploading.value = true;
  try {
    const file = docFile.value;
    const base64 = await readAsBase64(file);
    await api.uploadStudentDocument(auth.activeOrgId, selected.value.id, {
      doc_type: docType.value,
      original_name: file.name,
      mime_type: file.type || 'application/octet-stream',
      content_base64: base64,
    });
    docFile.value = null;
    success.value = t('Document uploaded.');
    await openStudent(selected.value);
  } catch (err) {
    detailError.value = err;
  } finally {
    docUploading.value = false;
  }
}

async function setDocumentStatus(doc: StudentDocument, status: 'VERIFIED' | 'REJECTED'): Promise<void> {
  if (!auth.activeOrgId || !selected.value) return;
  detailError.value = null;
  try {
    await api.updateStudentDocument(auth.activeOrgId, selected.value.id, doc.id, { status });
    await openStudent(selected.value);
  } catch (err) {
    detailError.value = err;
  }
}

async function openDocument(doc: StudentDocument): Promise<void> {
  if (!auth.activeOrgId || !selected.value) return;
  detailError.value = null;
  try {
    const result = await api.getStudentDocumentUrl(auth.activeOrgId, selected.value.id, doc.id);
    window.open(`${API_BASE_URL}${result.url}`, '_blank', 'noopener');
  } catch (err) {
    detailError.value = err;
  }
}

onMounted(async () => {
  try {
    const result = await api.listStates();
    states.value = result.states;
  } catch {
    states.value = [];
  }
  await load();
});

watch(
  () => [auth.activeOrgId, auth.activeInstituteId],
  () => {
    success.value = '';
    selected.value = null;
    detail.value = null;
    showForm.value = false;
    void load(0);
  },
);
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('Students') }}</h1>
        <p class="m-0 mt-1">{{ t('Student records and documents') }}</p>
      </div>
      <Button v-if="canManage" :label="showForm ? t('Close form') : t('Add student')" @click="toggleCreateForm" />
    </div>

    <Card v-if="!canView">
      <template #content>
        <p v-if="instituteId === null" class="m-0">{{ t('You do not have permission to view students.') }}</p>
        <p v-else class="m-0">{{ t('You do not have permission to view students for this institute.') }}</p>
      </template>
    </Card>

    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
      <FormAlert :error="error" />

      <Card v-if="showForm && canManage" v-reveal>
        <template #title>{{ editingId === null ? t('Add student') : t('Edit student') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <p v-if="instituteId === null" class="m-0">{{ t('Select an institute in the header first.') }}</p>
            <FormAlert :error="formError" />
            <form v-if="instituteId !== null" class="grid formgrid" novalidate data-testid="student-form" @submit.prevent="save">
              <div class="field col-12 md:col-4">
                <label for="stu-code">{{ t('Student code') }}</label>
                <InputText id="stu-code" v-model="form.student_code" :disabled="editingId !== null" maxlength="40" fluid />
                <small>{{ t('Leave blank to generate automatically.') }}</small>
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-name">{{ t('Full name *') }}</label>
                <InputText id="stu-name" v-model="form.full_name" required maxlength="99" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-father">{{ t('Father name *') }}</label>
                <InputText id="stu-father" v-model="form.father_name" required maxlength="99" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-mother">{{ t('Mother name *') }}</label>
                <InputText id="stu-mother" v-model="form.mother_name" required maxlength="99" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-dob">{{ t('Date of birth *') }}</label>
                <InputText id="stu-dob" v-model="form.date_of_birth" type="date" required fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-gender">{{ t('Gender *') }}</label>
                <Select v-model="form.gender" input-id="stu-gender" :options="genderOptions" option-label="label" option-value="value" />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-mobile">{{ t('Mobile *') }}</label>
                <InputText id="stu-mobile" v-model="form.mobile" maxlength="10" inputmode="numeric" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-email">{{ t('Email') }}</label>
                <InputText id="stu-email" v-model="form.email" type="email" maxlength="191" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-qual">{{ t('Highest qualification *') }}</label>
                <Select v-model="form.sidh_highest_qualification" input-id="stu-qual" :options="qualificationOptions" option-label="label" option-value="value" />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-tenth">{{ t('Class 10 subjects') }}</label>
                <Select v-model="form.tenth_subjects" input-id="stu-tenth" :options="tenthOptions" option-label="label" option-value="value" show-clear :placeholder="t('Not entered')" />
                <small>{{ t('Needed for trades such as Electrician and Fitter. See the marksheet.') }}</small>
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-domicile">{{ t('Domicile state') }}</label>
                <Select v-model="form.domicile_state_id" input-id="stu-domicile" :options="stateOptions" option-label="label" option-value="value" show-clear :placeholder="t('Not entered')" />
                <small>{{ t('Needed where the state reserves seats for its residents.') }}</small>
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-state">{{ t('State *') }}</label>
                <Select :model-value="form.state_id" input-id="stu-state" :options="stateOptions" option-label="label" option-value="value" :placeholder="t('Select state')" @update:model-value="(v) => { form.state_id = v ? String(v) : ''; void onStateChange(); }" />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-district">{{ t('District *') }}</label>
                <Select v-model="form.district_id" input-id="stu-district" :options="districtOptions" option-label="label" option-value="value" :disabled="!form.state_id" :placeholder="t('Select district')" />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-category">{{ t('Reservation category *') }}</label>
                <Select v-model="form.reservation_category_id" input-id="stu-category" :options="categoryOptions" option-label="label" option-value="value" :disabled="!form.state_id" />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-village">{{ t('Village / city *') }}</label>
                <InputText id="stu-village" v-model="form.village_city" required maxlength="150" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-address">{{ t('Address *') }}</label>
                <InputText id="stu-address" v-model="form.address_line" required maxlength="255" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-pin">{{ t('PIN code *') }}</label>
                <InputText id="stu-pin" v-model="form.pin_code" maxlength="6" inputmode="numeric" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-aadhaar">{{ t('Aadhaar last 4 digits') }}</label>
                <InputText id="stu-aadhaar" v-model="form.aadhaar_last4" maxlength="4" inputmode="numeric" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-apaar">{{ t('APAAR ID') }}</label>
                <InputText id="stu-apaar" v-model="form.apaar_id" maxlength="20" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-apaar-consent">{{ t('APAAR consent given on') }}</label>
                <InputText id="stu-apaar-consent" v-model="form.apaar_consent_on" type="date" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-name-hi">{{ t('Name in Hindi') }}</label>
                <InputText id="stu-name-hi" v-model="form.full_name_hi" maxlength="150" lang="hi" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-guardian">{{ t('Guardian name') }}</label>
                <InputText id="stu-guardian" v-model="form.guardian_name" maxlength="150" fluid />
                <small>{{ t('If someone other than the parents is responsible.') }}</small>
              </div>
              <div class="field col-12 md:col-4">
                <label for="stu-relation">{{ t('Relation with the guardian') }}</label>
                <InputText id="stu-relation" v-model="form.guardian_relation" maxlength="40" fluid />
              </div>
              <div class="field col-12 md:col-4 flex align-items-center gap-4">
                <div class="flex align-items-center gap-2">
                  <Checkbox v-model="form.is_ews" input-id="stu-ews" binary />
                  <label for="stu-ews">{{ t('EWS') }}</label>
                </div>
                <div class="flex align-items-center gap-2">
                  <Checkbox v-model="form.is_pwd" input-id="stu-pwd" binary />
                  <label for="stu-pwd">{{ t('PwD') }}</label>
                </div>
              </div>
              <div v-if="form.is_pwd" class="field col-12 md:col-4">
                <label for="stu-pwd-cat">{{ t('PwD category *') }}</label>
                <Select v-model="form.pwd_category" input-id="stu-pwd-cat" :options="pwdOptions" option-label="label" option-value="value" />
              </div>
              <div class="col-12 flex flex-wrap gap-2">
                <Button type="submit" :label="saving ? t('Saving…') : t('Save student')" :disabled="saving" />
                <Button type="button" severity="secondary" :label="t('Cancel')" @click="showForm = false" />
              </div>
            </form>
          </div>
        </template>
      </Card>

      <Card>
        <template #title>{{ t('Students') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <form class="flex flex-wrap align-items-end gap-2" @submit.prevent="load(0)">
              <div class="field m-0">
                <label for="stu-search" class="text-sm">{{ t('Search') }}</label>
                <InputText id="stu-search" v-model="search" :placeholder="t('Name, father, mobile or code')" />
              </div>
              <Button type="submit" :label="t('Search')" />
            </form>
            <p v-if="loading && students.length === 0" class="m-0">{{ t('Loading…') }}</p>
            <p v-else-if="students.length === 0" class="m-0">{{ t('No students found.') }}</p>
            <DataTable v-else :value="students" selectionMode="single" :metaKeySelection="false" @row-select="(e) => openStudent(e.data)">
              <Column :header="t('Code')"><template #body="{ data }"><code>{{ data.student_code }}</code></template></Column>
              <Column :header="t('Name')"><template #body="{ data }">{{ data.full_name }}</template></Column>
              <Column :header="t('Father name')"><template #body="{ data }">{{ data.father_name }}</template></Column>
              <Column :header="t('Mobile')"><template #body="{ data }">{{ data.mobile }}</template></Column>
              <Column :header="t('Date of birth')"><template #body="{ data }">{{ formatDate(data.date_of_birth) }}</template></Column>
              <Column :header="t('Enrollment')">
                <template #body="{ data }">
                  <Tag v-if="data.enrollment_status" :value="t(data.enrollment_status)" :severity="data.enrollment_status === 'ACTIVE' ? 'success' : 'info'" />
                  <span v-else>—</span>
                </template>
              </Column>
            </DataTable>
            <ListPager v-if="students.length > 0" :offset="offset" :count="students.length" :total="total" :page-size="PAGE_SIZE" :disabled="loading" @go="load" />
          </div>
        </template>
      </Card>

      <Card v-if="selected" v-reveal="selected.id">
        <template #title>
          <div class="flex flex-wrap align-items-center justify-content-between gap-2">
            <span>{{ detail?.full_name ?? selected.full_name }} ({{ detail?.student_code ?? selected.student_code }})</span>
            <div class="flex gap-2">
              <Button v-if="canManage" size="small" severity="secondary" data-testid="edit-student" :label="t('Edit student')" @click="openEdit" />
              <Button v-if="canErase" size="small" severity="secondary" :label="t('Download all data')" @click="exportData" />
              <Button v-if="canErase" size="small" severity="danger" variant="outlined" :label="t('Erase data')" @click="askErase" />
              <Button size="small" severity="secondary" :label="t('Close')" @click="selected = null" />
            </div>
          </div>
        </template>
        <template #content>
          <div class="flex flex-column gap-3">
            <FormAlert :error="detailError" />
            <p v-if="detailLoading && !detail" class="m-0">{{ t('Loading…') }}</p>
            <template v-else-if="detail">
              <img v-if="photoUrl" :src="photoUrl" :alt="t('Photo of {name}', { name: detail.full_name })" class="border-round student-photo" />
              <div class="grid">
                <div v-if="detail.full_name_hi" class="col-12 md:col-4"><span class="text-sm">{{ t('Name in Hindi') }}:</span> {{ detail.full_name_hi }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Father name') }}:</span> {{ detail.father_name }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Mother name') }}:</span> {{ detail.mother_name }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Mobile') }}:</span> {{ detail.mobile }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Email') }}:</span> {{ detail.email ?? '—' }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Gender') }}:</span> {{ t(detail.gender) }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Highest qualification') }}:</span> {{ qualificationOptions.find((o) => o.value === detail!.sidh_highest_qualification)?.label }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Class 10 subjects') }}:</span> {{ tenthOptions.find((o) => o.value === detail!.tenth_subjects)?.label ?? '—' }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Domicile state') }}:</span> {{ stateOptions.find((o) => o.value === String(detail!.domicile_state_id))?.label ?? '—' }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Aadhaar last 4 digits') }}:</span> {{ detail.aadhaar_last4 ?? '—' }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('APAAR ID') }}:</span> {{ detail.apaar_id ?? '—' }}</div>
                <div v-if="detail.guardian_name" class="col-12 md:col-4"><span class="text-sm">{{ t('Guardian') }}:</span> {{ detail.guardian_name }}<template v-if="detail.guardian_relation"> ({{ detail.guardian_relation }})</template></div>
                <div class="col-12 md:col-8"><span class="text-sm">{{ t('Address') }}:</span> {{ detail.address_line }}, {{ detail.village_city }} ({{ detail.pin_code }})</div>
              </div>

              <QualificationsPanel :org-id="detail.organization_id" :student-id="detail.id" :qualifications="qualifications" :documents="documents" :can-manage="canManage" @changed="qualificationsChanged" />

              <h3 class="m-0">{{ t('Documents') }}</h3>
              <div v-if="canManage" class="flex flex-wrap align-items-end gap-2">
                <div class="field m-0">
                  <label for="doc-type" class="text-sm">{{ t('Document type') }}</label>
                  <Select v-model="docType" input-id="doc-type" :options="docTypeOptions" option-label="label" option-value="value" />
                </div>
                <FileUpload mode="basic" :auto="false" :show-upload-button="false" :choose-label="t('Choose file')" accept="image/*,.pdf" @select="onFileSelect" />
                <Button :label="docUploading ? t('Uploading…') : t('Upload document')" :disabled="docUploading" @click="uploadDocument" />
              </div>
              <p v-if="documents.length === 0" class="m-0">{{ t('No documents uploaded.') }}</p>
              <DataTable v-else :value="documents">
                <Column :header="t('Type')"><template #body="{ data }">{{ t(data.doc_type) }}</template></Column>
                <Column :header="t('File')"><template #body="{ data }">{{ data.original_name }}</template></Column>
                <Column :header="t('Status')">
                  <template #body="{ data }">
                    <Tag :value="t(data.status)" :severity="data.status === 'VERIFIED' ? 'success' : data.status === 'REJECTED' ? 'danger' : 'info'" />
                  </template>
                </Column>
                <Column :header="t('Actions')">
                  <template #body="{ data }">
                    <div class="flex flex-wrap gap-1">
                      <Button size="small" severity="secondary" :label="t('Open')" @click="openDocument(data)" />
                      <template v-if="canManage && data.status !== 'VERIFIED'">
                        <Button size="small" :label="t('Verify')" @click="setDocumentStatus(data, 'VERIFIED')" />
                      </template>
                      <template v-if="canManage && data.status !== 'REJECTED'">
                        <Button size="small" severity="danger" :label="t('Reject')" @click="setDocumentStatus(data, 'REJECTED')" />
                      </template>
                    </div>
                  </template>
                </Column>
              </DataTable>
            </template>
          </div>
        </template>
      </Card>
      <Dialog v-model:visible="eraseOpen" modal :header="t('Erase the data of {name}', { name: selected?.full_name ?? '' })" class="w-full max-w-30rem">
        <form class="flex flex-column gap-3" novalidate @submit.prevent="eraseData">
          <p class="m-0">{{ t('Name, contact, documents and qualifications are deleted for ever. This works only for a person who was never enrolled and has no open application; records of a trainee must be kept.') }}</p>
          <FormAlert :error="eraseError" />
          <div class="field m-0">
            <label for="erase-reason">{{ t('Reason') }}</label>
            <InputText id="erase-reason" v-model="eraseReason" maxlength="255" fluid />
          </div>
          <div class="flex justify-content-end gap-2">
            <Button type="button" severity="secondary" :label="t('Cancel')" @click="eraseOpen = false" />
            <Button type="submit" severity="danger" :label="t('Erase for ever')" :disabled="erasing" />
          </div>
        </form>
      </Dialog>
    </template>
  </section>
</template>

<style scoped>
.student-photo {
  width: 7rem;
  height: 9rem;
  object-fit: cover;
}
</style>
