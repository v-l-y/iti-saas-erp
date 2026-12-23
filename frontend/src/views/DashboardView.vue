<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Tag from 'primevue/tag';
import { api } from '../api';
import type { CalendarDate, Dashboard, DashboardFigures } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import { codeLabel, formatDate } from '../format';
import { t } from '../i18n';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const data = ref<Dashboard | null>(null);
const dates = ref<CalendarDate[]>([]);
const error = ref<unknown>(null);
const loading = ref(false);

let latest = 0;
async function load(): Promise<void> {
  const ticket = ++latest;
  if (!auth.activeOrgId) return;
  error.value = null;
  loading.value = true;
  try {
    const [result, calendar] = await Promise.all([api.dashboard(auth.activeOrgId), api.calendar()]);
    if (ticket === latest) {
      data.value = result;
      dates.value = calendar.dates;
    }
  } catch (err) {
    if (ticket === latest) {
      data.value = null;
      error.value = err;
    }
  } finally {
    if (ticket === latest) loading.value = false;
  }
}

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const money = (v: string | null) => (v === null ? '—' : rupees.format(Number(v)));
const count = (v: number | null) => (v === null ? '—' : v.toLocaleString('en-IN'));
function attendance(f: DashboardFigures): string {
  if (f.attendance_marked === null) return '—';
  if (f.attendance_marked === 0) return t('Not marked');
  return `${Math.round((100 * (f.attendance_present ?? 0)) / f.attendance_marked)}%`;
}

/** Figures nobody in this list may see are left out. */
const tiles = computed(() => {
  const f = data.value?.totals;
  if (!f) return [];
  return [
    { key: 'trainees', label: 'Trainees', value: count(f.trainees), note: f.sanctioned_seats === null ? '' : t('{count} sanctioned seats', { count: count(f.sanctioned_seats) }), show: f.trainees !== null },
    { key: 'attendance', label: 'Present today', value: attendance(f), note: f.attendance_marked ? t('{count} trainees marked', { count: count(f.attendance_marked) }) : '', show: f.attendance_marked !== null },
    { key: 'collected', label: 'Collected today', value: money(f.collected_today), note: t('{amount} this month', { amount: money(f.collected_this_month) }), show: f.collected_today !== null },
    { key: 'outstanding', label: 'Fees outstanding', value: money(f.fee_outstanding), note: '', show: f.fee_outstanding !== null },
    { key: 'compliance', label: 'Urgent compliance items', value: count(f.compliance_urgent), note: t('{count} open in total', { count: count(f.compliance_open) }), show: f.compliance_urgent !== null },
  ].filter((tile) => tile.show);
});

function choose(instituteId: number): void {
  auth.selectInstitute(instituteId);
}

onMounted(() => void load());
watch(() => auth.activeOrgId, () => void load());
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('Dashboard') }}</h1>
        <p v-if="data" class="m-0 mt-1">{{ t('As of {date}', { date: data.date }) }}</p>
      </div>
      <Button severity="secondary" :label="t('Refresh')" :disabled="loading" @click="load" />
    </div>
    <FormAlert :error="error" />
    <p v-if="loading && !data" class="m-0">{{ t('Loading…') }}</p>

    <template v-if="data">
      <div v-if="tiles.length > 0" class="grid" data-testid="dashboard-tiles">
        <div v-for="tile in tiles" :key="tile.key" class="col-12 sm:col-6 lg:col">
          <Card class="h-full" :data-testid="`tile-${tile.key}`">
            <template #content>
              <div class="text-sm font-semibold">{{ t(tile.label) }}</div>
              <div class="text-3xl font-bold mt-1">{{ tile.value }}</div>
              <div class="text-sm mt-1">{{ tile.note }}</div>
            </template>
          </Card>
        </div>
      </div>
      <Card>
        <template #title>{{ t('By institute') }}</template>
        <template #content>
          <p v-if="data.institutes.length === 0" class="m-0">{{ t('No active institutes yet.') }}</p>
          <DataTable v-else :value="data.institutes" data-testid="dashboard-institutes" scrollable>
            <Column :header="t('Institute')">
              <template #body="{ data: row }">
                <span class="font-semibold">{{ row.name }}</span>
                <div class="text-sm">{{ row.mis_code }}</div>
              </template>
            </Column>
            <Column :header="t('Trainees')"><template #body="{ data: row }">{{ row.trainees === null ? '—' : t('{count} of {limit}', { count: row.trainees, limit: row.sanctioned_seats ?? 0 }) }}</template></Column>
            <Column :header="t('Without PRN')"><template #body="{ data: row }">{{ count(row.without_prn) }}</template></Column>
            <Column :header="t('Applications to decide')"><template #body="{ data: row }">{{ count(row.applications_open) }}</template></Column>
            <Column :header="t('Present today')"><template #body="{ data: row }">{{ attendance(row) }}</template></Column>
            <Column :header="t('Collected today')"><template #body="{ data: row }">{{ money(row.collected_today) }}</template></Column>
            <Column :header="t('Collected this month')"><template #body="{ data: row }">{{ money(row.collected_this_month) }}</template></Column>
            <Column :header="t('Fees outstanding')"><template #body="{ data: row }">{{ money(row.fee_outstanding) }}</template></Column>
            <Column :header="t('Compliance')">
              <template #body="{ data: row }">
                <template v-if="row.compliance_open === null">—</template>
                <Button v-else as="router-link" :to="{ name: 'compliance' }" variant="text" size="small" @click="choose(row.institute_id)">
                  <Tag v-if="row.compliance_urgent" severity="danger" :value="t('{count} urgent', { count: row.compliance_urgent })" />
                  <span v-else>{{ t('{count} open', { count: row.compliance_open }) }}</span>
                </Button>
              </template>
            </Column>
          </DataTable>
        </template>
      </Card>
      <Card v-if="dates.length > 0">
        <template #title>{{ t('Dates from DGT and the State, next four months') }}</template>
        <template #content>
          <DataTable :value="dates" data-testid="dashboard-dates" scrollable :rows="10" :paginator="dates.length > 10">
            <Column :header="t('Date')"><template #body="{ data: row }"><span class="white-space-nowrap">{{ formatDate(row.start_date) }}<template v-if="row.end_date"> – {{ formatDate(row.end_date) }}</template></span></template></Column>
            <Column :header="t('What')"><template #body="{ data: row }"><span class="font-semibold">{{ t(codeLabel(row.kind)) }}</span></template></Column>
            <Column :header="t('For')">
              <template #body="{ data: row }">
                {{ row.title }}<template v-if="row.training_pattern !== 'ALL'"> · {{ t(row.training_pattern.replaceAll('_', ' ')) }}</template><template v-if="row.course_year"> · {{ t('Year {n}', { n: row.course_year }) }}</template>
              </template>
            </Column>
            <Column :header="t('Source order reference')"><template #body="{ data: row }"><span class="text-sm">{{ row.source_order_reference ?? '—' }}</span></template></Column>
          </DataTable>
        </template>
      </Card>
    </template>
  </section>
</template>
