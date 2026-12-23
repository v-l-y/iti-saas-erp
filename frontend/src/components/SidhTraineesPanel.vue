<script setup lang="ts">
import { ref, watch } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Checkbox from 'primevue/checkbox';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Tag from 'primevue/tag';
import { api } from '../api';
import type { SidhTrainee } from '../api/types';
import { downloadCsv, downloadText } from '../csv';
import { indianToday } from '../format';
import { t } from '../i18n';
import FormAlert from './FormAlert.vue';

const props = defineProps<{ orgId: number; instituteId: number }>();

const PROBLEMS: Record<string, string> = {
  MISSING: 'not filled in', CHARACTERS: 'has characters SIDH does not accept', FORMAT: 'is not in the right format', OUT_OF_RANGE: 'is outside the admission dates',
};
const FIELDS: Record<string, string> = {
  StateRegNumber: 'State registration number', TraineeName: 'Trainee name', FatherGuardianName: "Father's name", MotherName: "Mother's name",
  MobileNumber: 'Mobile', EmailID: 'Email', AdmissionDate: 'Admission date',
};

const trainees = ref<SidhTrainee[] | null>(null);
const all = ref(false);
const loading = ref(false);
const error = ref<unknown>(null);

let latest = 0;
async function load(): Promise<void> {
  const ticket = ++latest;
  error.value = null;
  loading.value = true;
  try {
    const result = await api.listSidhTrainees(props.orgId, props.instituteId, all.value);
    if (ticket === latest) trainees.value = result.trainees;
  } catch (err) {
    if (ticket === latest) error.value = err;
  } finally {
    if (ticket === latest) loading.value = false;
  }
}

/** Only complete rows go into the file: SIDH refuses the others, and they would come back one by one. */
const ready = () => (trainees.value ?? []).filter((r) => r.problems.length === 0).map((r) => r.record);
const fileName = (type: string) => `sidh-trainees-${indianToday()}.${type}`;

function saveCsv(): void {
  const records = ready();
  if (records.length > 0) downloadCsv(fileName('csv'), [Object.keys(records[0]!), ...records.map((r) => Object.values(r))]);
}
function saveJson(): void {
  downloadText(fileName('json'), JSON.stringify(ready(), null, 2), 'application/json');
}

watch(() => [props.orgId, props.instituteId], () => {
  latest++;
  trainees.value = null;
});
</script>

<template>
  <Card data-testid="sidh-trainees">
    <template #title>{{ t('Trainee list for the SIDH upload') }}</template>
    <template #content>
      <div class="flex flex-column gap-3">
        <p class="m-0">{{ t('The fields and values DGT gives for the admission upload (Annexure-II and IV). The Aadhaar number is not kept in this software; its field stays empty.') }}</p>
        <div class="flex flex-wrap align-items-center gap-3">
          <div class="flex align-items-center gap-2">
            <Checkbox v-model="all" input-id="sidh-all" binary />
            <label for="sidh-all">{{ t('Also trainees who have a PRN') }}</label>
          </div>
          <Button size="small" :label="loading ? t('Loading…') : t('Check the list')" :disabled="loading" @click="load" />
          <template v-if="trainees && ready().length > 0">
            <Button size="small" severity="secondary" :label="t('Download CSV')" @click="saveCsv" />
            <Button size="small" severity="secondary" :label="t('Download JSON')" @click="saveJson" />
          </template>
        </div>
        <FormAlert :error="error" />
        <template v-if="trainees">
          <p class="m-0" data-testid="sidh-summary">{{ t('{ready} of {total} trainees are ready. Only these go into the file.', { ready: ready().length, total: trainees.length }) }}</p>
          <DataTable v-if="trainees.length > 0" :value="trainees" scrollable :rows="25" :paginator="trainees.length > 25">
            <Column :header="t('Student')"><template #body="{ data }">{{ data.record.TraineeName }} ({{ data.student_code }})</template></Column>
            <Column :header="t('Batch')"><template #body="{ data }">{{ data.batch_code }}</template></Column>
            <Column header="PRN"><template #body="{ data }">{{ data.prn ?? '—' }}</template></Column>
            <Column :header="t('To correct')">
              <template #body="{ data }">
                <Tag v-if="data.problems.length === 0" severity="success" :value="t('Ready')" />
                <ul v-else class="m-0 pl-3">
                  <li v-for="p in data.problems" :key="p.field">{{ t(FIELDS[p.field] ?? p.field) }}: {{ t(PROBLEMS[p.problem] ?? p.problem) }}</li>
                </ul>
              </template>
            </Column>
          </DataTable>
        </template>
      </div>
    </template>
  </Card>
</template>
