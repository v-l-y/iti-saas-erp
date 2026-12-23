<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Button from 'primevue/button';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import InputText from 'primevue/inputtext';
import Select from 'primevue/select';
import Tag from 'primevue/tag';
import { api } from '../api';
import type { QualificationBody, StudentDocument, StudentQualification } from '../api/types';
import { t } from '../i18n';
import FormAlert from './FormAlert.vue';

/** Examinations a trainee passed before admission, as on the marksheets. */
const props = defineProps<{ orgId: number; studentId: number; qualifications: StudentQualification[]; documents: StudentDocument[]; canManage: boolean }>();
const emit = defineEmits<{ changed: [message: string] }>();

const LEVELS: Record<StudentQualification['level'], string> = {
  '8TH': 'Class 8', '10TH': 'Class 10', '12TH': 'Class 12', ITI: 'ITI', DIPLOMA: 'Diploma', GRADUATE: 'Graduate', OTHER: 'Other',
};
const RESULT_TYPES: Record<StudentQualification['result_type'], string> = { MARKS: 'Marks', CGPA: 'CGPA', GRADE: 'Grade' };
const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label: t(label) }));
const levelOptions = options(LEVELS);
const resultOptions = options(RESULT_TYPES);
const documentOptions = computed(() => props.documents.map((d) => ({ value: d.file_id, label: `${t(d.doc_type)} — ${d.original_name}` })));

const empty = () => ({
  level: '10TH' as StudentQualification['level'], board_university: '', institution_name: '', passing_year: '', roll_number: '',
  result_type: 'MARKS' as StudentQualification['result_type'], marks_obtained: '', max_marks: '', cgpa: '', grade: '', percentage: '', certificate_file_id: null as number | null,
});
const form = ref(empty());
/** null: closed; 0: a new entry. */
const editing = ref<number | null>(null);
const error = ref<unknown>(null);
const working = ref(false);

function open(row: StudentQualification | null): void {
  error.value = null;
  editing.value = row?.id ?? 0;
  const text = (value: string | number | null) => (value === null ? '' : String(value));
  form.value = row
    ? {
        level: row.level, board_university: row.board_university, institution_name: text(row.institution_name), passing_year: text(row.passing_year), roll_number: text(row.roll_number),
        result_type: row.result_type, marks_obtained: text(row.marks_obtained), max_marks: text(row.max_marks), cgpa: text(row.cgpa), grade: text(row.grade),
        percentage: row.result_type === 'MARKS' ? '' : text(row.percentage), certificate_file_id: row.certificate_file_id,
      }
    : empty();
}

async function run(action: () => Promise<unknown>, message: string): Promise<void> {
  error.value = null;
  working.value = true;
  try {
    await action();
    editing.value = null;
    emit('changed', message);
  } catch (err) {
    error.value = err;
  } finally {
    working.value = false;
  }
}

async function save(): Promise<void> {
  const f = form.value;
  const number = (value: string) => (String(value).trim() === '' ? null : Number(value));
  const result = f.result_type === 'MARKS' ? [f.marks_obtained, f.max_marks] : [f.result_type === 'CGPA' ? f.cgpa : f.grade];
  if (!f.board_university.trim() || !f.passing_year || result.some((v) => String(v).trim() === '')) {
    error.value = new Error(t('Enter the board, the passing year and the result.'));
    return;
  }
  const body: QualificationBody = {
    level: f.level, board_university: f.board_university.trim(), institution_name: f.institution_name.trim() || null, passing_year: Number(f.passing_year), roll_number: f.roll_number.trim() || null,
    result_type: f.result_type, certificate_file_id: f.certificate_file_id,
    ...(f.result_type === 'MARKS' ? { marks_obtained: number(f.marks_obtained), max_marks: number(f.max_marks) } : { percentage: number(f.percentage) }),
    ...(f.result_type === 'CGPA' ? { cgpa: number(f.cgpa) } : {}), ...(f.result_type === 'GRADE' ? { grade: f.grade.trim() } : {}),
  };
  const id = editing.value;
  await run(() => (id ? api.updateQualification(props.orgId, props.studentId, id, body) : api.addQualification(props.orgId, props.studentId, body)), t('Earlier examination saved.'));
}
const verify = (id: number) => run(() => api.verifyQualification(props.orgId, props.studentId, id), t('Earlier examination verified.'));
const remove = (id: number) => run(() => api.removeQualification(props.orgId, props.studentId, id), t('Earlier examination removed.'));

function resultText(row: StudentQualification): string {
  const own = row.result_type === 'MARKS' ? `${Number(row.marks_obtained)} / ${Number(row.max_marks)}` : row.result_type === 'CGPA' ? `CGPA ${Number(row.cgpa)}` : row.grade ?? '';
  return row.percentage === null ? own : `${own} (${Number(row.percentage)}%)`;
}

watch(() => props.studentId, () => {
  editing.value = null;
  error.value = null;
});
</script>

<template>
  <div class="flex flex-column gap-3" data-testid="qualifications">
    <div class="flex flex-wrap align-items-center justify-content-between gap-2">
      <h3 class="m-0">{{ t('Earlier examinations') }}</h3>
      <Button v-if="canManage && editing === null" size="small" severity="secondary" :label="t('Add examination')" @click="open(null)" />
    </div>
    <FormAlert :error="error" />
    <form v-if="editing !== null" class="grid formgrid" novalidate @submit.prevent="save">
      <div class="field col-12 md:col-3"><label for="qual-level">{{ t('Examination') }} *</label><Select v-model="form.level" input-id="qual-level" :options="levelOptions" option-label="label" option-value="value" fluid /></div>
      <div class="field col-12 md:col-5"><label for="qual-board">{{ t('Board or university') }} *</label><InputText id="qual-board" v-model="form.board_university" maxlength="200" fluid /></div>
      <div class="field col-12 md:col-4"><label for="qual-school">{{ t('School or institution') }}</label><InputText id="qual-school" v-model="form.institution_name" maxlength="200" fluid /></div>
      <div class="field col-6 md:col-3"><label for="qual-year">{{ t('Passing year') }} *</label><InputText id="qual-year" v-model="form.passing_year" type="number" min="1950" max="2100" fluid /></div>
      <div class="field col-6 md:col-3"><label for="qual-roll">{{ t('Roll number') }}</label><InputText id="qual-roll" v-model="form.roll_number" maxlength="50" fluid /></div>
      <div class="field col-12 md:col-3"><label for="qual-type">{{ t('Result given as') }} *</label><Select v-model="form.result_type" input-id="qual-type" :options="resultOptions" option-label="label" option-value="value" fluid /></div>
      <template v-if="form.result_type === 'MARKS'">
        <div class="field col-6 md:col-3"><label for="qual-marks">{{ t('Marks obtained') }} *</label><InputText id="qual-marks" v-model="form.marks_obtained" type="number" min="0" step="0.01" fluid /></div>
        <div class="field col-6 md:col-3"><label for="qual-max">{{ t('Maximum marks') }} *</label><InputText id="qual-max" v-model="form.max_marks" type="number" min="1" step="0.01" fluid /></div>
      </template>
      <template v-else>
        <div v-if="form.result_type === 'CGPA'" class="field col-6 md:col-3"><label for="qual-cgpa">CGPA *</label><InputText id="qual-cgpa" v-model="form.cgpa" type="number" min="0" max="10" step="0.01" fluid /></div>
        <div v-else class="field col-6 md:col-3"><label for="qual-grade">{{ t('Grade') }} *</label><InputText id="qual-grade" v-model="form.grade" maxlength="10" fluid /></div>
        <div class="field col-6 md:col-3"><label for="qual-pct">{{ t('Percentage') }}</label><InputText id="qual-pct" v-model="form.percentage" type="number" min="0" max="100" step="0.01" fluid /><small>{{ t('Only if the marksheet states it.') }}</small></div>
      </template>
      <div v-if="documentOptions.length > 0" class="field col-12 md:col-6"><label for="qual-doc">{{ t('Uploaded marksheet') }}</label><Select v-model="form.certificate_file_id" input-id="qual-doc" :options="documentOptions" option-label="label" option-value="value" show-clear :placeholder="t('Not chosen')" fluid /></div>
      <div class="col-12 flex flex-wrap gap-2">
        <Button type="submit" :label="working ? t('Saving…') : t('Save')" :disabled="working" />
        <Button type="button" severity="secondary" :label="t('Cancel')" :disabled="working" @click="editing = null" />
      </div>
    </form>
    <p v-if="qualifications.length === 0" class="m-0">{{ t('No earlier examination entered.') }}</p>
    <DataTable v-else :value="qualifications" data-key="id">
      <Column :header="t('Examination')"><template #body="{ data }">{{ t(LEVELS[data.level as StudentQualification['level']]) }}, {{ data.passing_year }}</template></Column>
      <Column :header="t('Board or university')"><template #body="{ data }">{{ data.board_university }}<template v-if="data.institution_name"><br /><small>{{ data.institution_name }}</small></template></template></Column>
      <Column :header="t('Roll number')"><template #body="{ data }">{{ data.roll_number ?? '—' }}</template></Column>
      <Column :header="t('Result')"><template #body="{ data }">{{ resultText(data) }}</template></Column>
      <Column :header="t('Status')"><template #body="{ data }"><Tag :value="data.verified_at ? t('VERIFIED') : t('Not checked')" :severity="data.verified_at ? 'success' : 'info'" /></template></Column>
      <Column v-if="canManage" :header="t('Actions')">
        <template #body="{ data }">
          <div class="flex flex-wrap gap-1">
            <Button v-if="!data.verified_at" size="small" :label="t('Verify')" :disabled="working" @click="verify(data.id)" />
            <Button size="small" severity="secondary" :label="t('Edit')" :disabled="working" @click="open(data)" />
            <Button size="small" severity="danger" variant="outlined" :label="t('Remove')" :disabled="working" @click="remove(data.id)" />
          </div>
        </template>
      </Column>
    </DataTable>
  </div>
</template>
