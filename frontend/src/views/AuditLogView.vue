<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import InputText from 'primevue/inputtext';
import Select from 'primevue/select';
import Tag from 'primevue/tag';
import { api } from '../api';
import type { AuditLogEntry } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import ListPager from '../components/ListPager.vue';
import { codeLabel, formatDateTime } from '../format';
import { t } from '../i18n';
import { useAuthStore } from '../stores/auth';

const PAGE_SIZE = 50;

const auth = useAuthStore();
const entries = ref<AuditLogEntry[]>([]);
const total = ref(0);
const offset = ref(0);
const loading = ref(false);
const error = ref<unknown>(null);

const search = ref('');
const fromDate = ref('');
const toDate = ref('');
const outcome = ref('');
/** One record, chosen from the list: everything that ever happened to it. */
const record = ref<{ type: string; id: number } | null>(null);
const expanded = ref<Record<string, boolean>>({});

const outcomes = [
  { value: '', label: t('All outcomes') },
  ...['SUCCESS', 'DENIED', 'FAILED'].map((value) => ({ value, label: t(value) })),
];
const canView = computed(() => auth.canAnywhere('audit.view'));

let latest = 0;
async function load(at = 0): Promise<void> {
  const ticket = ++latest;
  if (!auth.activeOrgId || !canView.value) return;
  error.value = null;
  loading.value = true;
  try {
    const result = await api.listAuditLogs(auth.activeOrgId, {
      institute_id: auth.activeInstituteId, q: search.value.trim(), date_from: fromDate.value, date_to: toDate.value, outcome: outcome.value,
      entity_type: record.value?.type, entity_id: record.value?.id, limit: PAGE_SIZE, offset: at,
    });
    if (ticket !== latest) return;
    entries.value = result.entries;
    total.value = result.total;
    offset.value = at;
    expanded.value = {};
  } catch (err) {
    if (ticket === latest) error.value = err;
  } finally {
    if (ticket === latest) loading.value = false;
  }
}

function showRecord(entry: AuditLogEntry | null): void {
  record.value = entry?.entity_type && entry.entity_id !== null ? { type: entry.entity_type, id: entry.entity_id } : null;
  void load();
}

const text = (value: unknown): string => (value === null || value === undefined || value === '' ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value));

/** One row per field. After a change the old value stands beside it; a field that stayed the same is left out. */
function changes(entry: AuditLogEntry): { field: string; before: string; after: string }[] {
  const before = entry.old_data ?? {};
  const after = entry.new_data;
  const fields = Object.keys(after ?? before);
  return fields
    .map((key) => ({ field: codeLabel(key), before: text(before[key]), after: after ? text(after[key]) : '—' }))
    .filter((row) => row.before !== row.after);
}

onMounted(() => void load());
watch(() => [auth.activeOrgId, auth.activeInstituteId], () => {
  record.value = null;
  void load();
});
</script>

<template>
  <section class="flex flex-column gap-3">
    <div>
      <h1 class="m-0">{{ t('Audit log') }}</h1>
      <p class="m-0 mt-1">{{ t('Who changed what, and when. Entries cannot be changed or deleted.') }}</p>
    </div>
    <Card>
      <template #content>
        <div class="flex flex-column gap-3">
          <form class="flex flex-wrap align-items-end gap-2" @submit.prevent="load()">
            <div class="field m-0">
              <label for="au-q" class="text-sm">{{ t('Person or action') }}</label>
              <InputText id="au-q" v-model="search" maxlength="100" />
            </div>
            <div class="field m-0">
              <label for="au-from" class="text-sm">{{ t('From date') }}</label>
              <InputText id="au-from" v-model="fromDate" type="date" />
            </div>
            <div class="field m-0">
              <label for="au-to" class="text-sm">{{ t('To date') }}</label>
              <InputText id="au-to" v-model="toDate" type="date" />
            </div>
            <div class="field m-0">
              <label for="au-outcome" class="text-sm">{{ t('Outcome') }}</label>
              <Select v-model="outcome" input-id="au-outcome" :options="outcomes" :placeholder="outcomes[0]?.label" option-label="label" option-value="value" />
            </div>
            <Button type="submit" :label="t('Search')" :disabled="loading" />
          </form>
          <p v-if="record" class="m-0">
            {{ t('Only this record:') }} <strong>{{ t(codeLabel(record.type)) }} {{ record.id }}</strong>
            <Button variant="text" size="small" :label="t('Show all')" @click="showRecord(null)" />
          </p>
          <FormAlert :error="error" />
          <p v-if="loading && entries.length === 0" class="m-0">{{ t('Loading…') }}</p>
          <p v-else-if="entries.length === 0" class="m-0">{{ t('No entries found.') }}</p>
          <template v-else>
            <DataTable v-model:expanded-rows="expanded" :value="entries" data-key="id" data-testid="audit-log" scrollable>
              <Column expander style="width: 3rem" />
              <Column :header="t('Time')"><template #body="{ data }"><span class="white-space-nowrap">{{ formatDateTime(data.created_at) }}</span></template></Column>
              <Column :header="t('Person')"><template #body="{ data }">{{ data.user_name ?? t('System') }}</template></Column>
              <Column :header="t('Action')">
                <template #body="{ data }">
                  {{ t(codeLabel(data.action)) }}
                  <Tag v-if="data.outcome !== 'SUCCESS'" severity="danger" :value="t(data.outcome)" />
                </template>
              </Column>
              <Column :header="t('Record')">
                <template #body="{ data }">
                  <Button v-if="data.entity_type && data.entity_id !== null" variant="text" size="small" :label="`${t(codeLabel(data.entity_type))} ${data.entity_id}`" @click="showRecord(data)" />
                  <template v-else>—</template>
                </template>
              </Column>
              <Column :header="t('Institute')"><template #body="{ data }">{{ data.institute_name ?? '—' }}</template></Column>
              <template #expansion="{ data }">
                <div class="flex flex-column gap-2">
                  <p v-if="changes(data).length === 0" class="m-0">{{ t('No details were recorded.') }}</p>
                  <DataTable v-else :value="changes(data)" size="small">
                    <Column field="field" :header="t('Field')" />
                    <Column v-if="data.old_data" field="before" :header="t('Before')" body-style="overflow-wrap: anywhere" />
                    <Column field="after" :header="data.old_data ? t('After') : t('Value')" body-style="overflow-wrap: anywhere" />
                  </DataTable>
                  <span v-if="data.ip_address" class="text-sm">{{ t('IP address') }}: {{ data.ip_address }}</span>
                </div>
              </template>
            </DataTable>
            <ListPager :offset="offset" :count="entries.length" :total="total" :page-size="PAGE_SIZE" :disabled="loading" @go="load" />
          </template>
        </div>
      </template>
    </Card>
  </section>
</template>
