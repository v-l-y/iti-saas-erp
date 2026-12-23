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
import Tag from 'primevue/tag';
import { api } from '../api';
import type { AssessmentParty, FormativeComponent, FormativeProblem, FormativeSheet } from '../api/types';
import { useClasses } from '../classes';
import FormAlert from '../components/FormAlert.vue';
import { indianToday } from '../format';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const { courseYears, courseYearId, courseYearOptions, loadClasses } = useClasses();
const instituteId = computed(() => auth.activeInstituteId);
const canView = computed(() => instituteId.value !== null && auth.canInInstitute('training.view', instituteId.value));
const canEnter = computed(() => instituteId.value !== null && auth.canInInstitute('training.manage', instituteId.value));

const sheet = ref<FormativeSheet | null>(null);
const loading = ref(false);
const working = ref(false);
const error = ref<unknown>(null);
const success = ref('');

/** The component being entered; `known` when it already has marks. */
const editing = ref<{ known: boolean; name: string; party: AssessmentParty; max: string; date: string; assessor: number | null; marks: Record<number, string> } | null>(null);

const partyOptions = computed(() => [
  { value: 'ITI', label: t('ITI') },
  { value: 'INDUSTRY', label: t('Industry partner') },
]);
const problemLabels = computed<Record<FormativeProblem, string>>(() => ({
  NO_MARKS: t('No marks yet'),
  MARKS_MISSING: t('Some marks are missing'),
  PARTY_MISSING: t('Marks of both ITI and industry partner are needed'),
  SCHEME_MISMATCH: t('Maximum marks do not add up to {max}', { max: sheet.value?.scheme_max_marks ?? '' }),
}));
const assessorOptions = computed(() => (sheet.value?.assessors ?? []).map((a) => ({ value: a.id, label: `${a.name} (${a.designation})` })));
const componentTitle = (c: FormativeComponent) => (sheet.value?.is_dst ? `${c.assessment_component} (${c.assessed_by_party === 'ITI' ? t('ITI') : t('Industry partner')})` : c.assessment_component);

let latest = 0;
async function loadSheet(): Promise<void> {
  editing.value = null;
  sheet.value = null;
  if (!auth.activeOrgId || instituteId.value === null || courseYearId.value === null) return;
  const ticket = ++latest;
  loading.value = true;
  try {
    const result = await api.getFormativeMarks(auth.activeOrgId, instituteId.value, courseYearId.value);
    if (ticket === latest) sheet.value = result;
  } catch (err) {
    if (ticket === latest) error.value = err;
  } finally {
    if (ticket === latest) loading.value = false;
  }
}

async function load(): Promise<void> {
  error.value = null;
  success.value = '';
  sheet.value = null;
  if (!canView.value) return;
  try {
    await loadClasses();
  } catch (err) {
    error.value = err;
  }
}

function edit(index: number | null): void {
  success.value = '';
  error.value = null;
  const c = index === null ? null : sheet.value!.components[index]!;
  editing.value = {
    known: c !== null, name: c?.assessment_component ?? '', party: c?.assessed_by_party ?? 'ITI', max: c ? String(c.max_marks) : '', date: c ? c.assessed_on ?? '' : indianToday(), assessor: c?.assessed_by_staff_id ?? null,
    marks: Object.fromEntries(sheet.value!.trainees.map((r) => [r.enrollment_id, index === null || r.marks[index] == null ? '' : String(r.marks[index])])),
  };
}

async function save(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null || courseYearId.value === null || !editing.value || !sheet.value) return;
  const form = editing.value;
  success.value = '';
  error.value = null;
  const marks = sheet.value.trainees
    .filter((r) => !r.locked)
    .map((r) => ({ enrollment_id: r.enrollment_id, marks_obtained: String(form.marks[r.enrollment_id] ?? '').trim() === '' ? null : Number(form.marks[r.enrollment_id]) }));
  if (!form.name.trim() || !(Number(form.max) > 0)) {
    error.value = new Error(t('Enter the name of the component and its maximum marks.'));
    return;
  }
  if (!form.known && marks.every((m) => m.marks_obtained === null)) {
    error.value = new Error(t('Enter the marks of at least one trainee.'));
    return;
  }
  const taken = sheet.value.components.some((c) => c.assessed_by_party === form.party && c.assessment_component.toLowerCase() === form.name.trim().toLowerCase());
  if (!form.known && taken) {
    error.value = new Error(t('This component is already there. Use “Change” to edit its marks.'));
    return;
  }
  working.value = true;
  try {
    await api.saveFormativeMarks(auth.activeOrgId, instituteId.value, courseYearId.value, { assessment_component: form.name.trim(), assessed_by_party: form.party, max_marks: Number(form.max), assessed_on: form.date || null, assessed_by_staff_id: form.assessor, marks });
    await loadSheet();
    success.value = t('Marks saved.');
  } catch (err) {
    error.value = err;
  } finally {
    working.value = false;
  }
}

onMounted(() => void load());
watch(() => [auth.activeOrgId, auth.activeInstituteId], () => void load());
watch(courseYearId, () => {
  success.value = '';
  error.value = null;
  void loadSheet();
});
</script>

<template>
  <section class="flex flex-column gap-3">
    <div>
      <h1 class="m-0">{{ t('Formative marks') }}</h1>
      <p class="m-0 mt-1">{{ auth.activeInstitute?.official_name ?? t('No institute selected') }}</p>
    </div>

    <Card v-if="instituteId === null">
      <template #content><p class="m-0">{{ t('Select an institute in the header to enter marks.') }}</p></template>
    </Card>
    <Card v-else-if="!canView">
      <template #content><p class="m-0">{{ t('You do not have permission to view marks for this institute.') }}</p></template>
    </Card>

    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
      <FormAlert :error="error" />
      <Card>
        <template #content>
          <p v-if="courseYears.length === 0" class="m-0">{{ t('No batch has started training yet. Create a batch first.') }}</p>
          <div v-else class="field m-0">
            <label for="fa-class">{{ t('Batch and year') }}</label>
            <Select v-model="courseYearId" input-id="fa-class" :options="courseYearOptions" option-label="label" option-value="value" fluid />
            <small v-if="sheet?.scheme_max_marks">{{ t('Maximum formative marks of this trade') }}: {{ sheet.scheme_max_marks }}</small>
          </div>
        </template>
      </Card>

      <p v-if="loading" class="m-0">{{ t('Loading…') }}</p>
      <template v-else-if="sheet">
        <Message v-if="sheet.is_dst" severity="info" :closable="false">{{ t('DST batch: marks of the ITI and the industry partner count equally.') }}</Message>

        <div v-if="canEnter && !editing && sheet.trainees.length > 0" class="flex flex-wrap gap-2">
          <Button :label="t('Add component')" @click="edit(null)" />
          <Button v-for="(c, i) in sheet.components" :key="`${c.assessed_by_party}|${c.assessment_component}`" severity="secondary" :label="t('Change {name}', { name: componentTitle(c) })" @click="edit(i)" />
        </div>

        <form v-if="editing" class="grid formgrid" novalidate @submit.prevent="save">
          <div class="field col-12 md:col-4"><label for="fa-name">{{ t('Component *') }}</label><InputText id="fa-name" v-model="editing.name" maxlength="80" :disabled="editing.known" :placeholder="t('For example: Unit test 1, Practical')" fluid /></div>
          <div v-if="sheet.is_dst" class="field col-12 md:col-3"><label for="fa-party">{{ t('Assessed by') }}</label><Select v-model="editing.party" input-id="fa-party" :options="partyOptions" option-label="label" option-value="value" :disabled="editing.known" fluid /></div>
          <div class="field col-12 md:col-2"><label for="fa-max">{{ t('Maximum marks') }} *</label><InputText id="fa-max" v-model="editing.max" type="number" min="0.01" step="0.01" fluid /></div>
          <div class="field col-12 md:col-3"><label for="fa-date">{{ t('Assessment date') }}</label><InputText id="fa-date" v-model="editing.date" type="date" :max="indianToday()" fluid /></div>
          <div v-if="assessorOptions.length > 0" class="field col-12 md:col-4"><label for="fa-assessor">{{ t('Instructor who assessed') }}</label><Select v-model="editing.assessor" input-id="fa-assessor" :options="assessorOptions" option-label="label" option-value="value" show-clear :placeholder="t('Not chosen')" fluid /></div>
          <div class="col-12 flex flex-wrap gap-2">
            <Button type="submit" :label="working ? t('Saving…') : t('Save marks')" :disabled="working" />
            <Button type="button" severity="secondary" :label="t('Cancel')" :disabled="working" @click="editing = null" />
          </div>
        </form>

        <DataTable :value="sheet.trainees" data-key="enrollment_id">
          <template #empty>{{ t('No trainees are enrolled in this batch.') }}</template>
          <Column :header="t('Trainee')"><template #body="{ data }">{{ data.student_name }}<br /><small>{{ data.student_code }} · {{ data.father_name }}</small></template></Column>
          <Column v-if="editing" :header="t('Marks')">
            <template #body="{ data }">
              <InputText v-model="editing.marks[data.enrollment_id]" type="number" min="0" :max="editing.max" step="0.01" :aria-label="`${t('Marks')} ${data.student_name}`" :disabled="data.locked" />
            </template>
          </Column>
          <template v-else>
            <Column v-for="(c, i) in sheet.components" :key="`${c.assessed_by_party}|${c.assessment_component}`" :header="`${componentTitle(c)} / ${c.max_marks}`"><template #body="{ data }">{{ data.marks[i] ?? '—' }}</template></Column>
            <Column :header="t('Total')"><template #body="{ data }">{{ data.total_marks }} / {{ data.total_max }}</template></Column>
            <Column :header="t('Percentage')">
              <template #body="{ data }">
                <div class="flex flex-column gap-1 align-items-start">
                  <span>{{ data.pct === null ? '—' : `${data.pct}%` }}</span>
                  <Tag v-if="data.problem" severity="warn" :value="problemLabels[data.problem as FormativeProblem]" />
                </div>
              </template>
            </Column>
          </template>
          <Column :header="t('SIDH')"><template #body="{ data }"><Tag v-if="data.locked" severity="info" :value="t('Uploaded, locked')" /><span v-else>—</span></template></Column>
        </DataTable>
      </template>
    </template>
  </section>
</template>
