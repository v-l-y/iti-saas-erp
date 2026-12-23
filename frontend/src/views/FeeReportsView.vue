<script setup lang="ts">
import { t } from '../i18n';
import { computed, onMounted, ref, watch } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import InputText from 'primevue/inputtext';
import Select from 'primevue/select';
import Tab from 'primevue/tab';
import TabList from 'primevue/tablist';
import TabPanel from 'primevue/tabpanel';
import TabPanels from 'primevue/tabpanels';
import Tabs from 'primevue/tabs';
import Tag from 'primevue/tag';
import { api } from '../api';
import type {
  Batch,
  FeeReportDayBook,
  FeeReportDefaulters,
  FeeReportDrawerReconciliation,
  FeeReportHeadWise,
  FeeReportOutstanding,
  FeeReportWaiverRefundRegister,
} from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import { useAuthStore } from '../stores/auth';
import { downloadCsv } from '../csv';
import { formatDate, indianToday } from '../format';

const auth = useAuthStore();
const instituteId = computed(() => auth.activeInstituteId);
const canView = computed(() => auth.canAnywhere('reports.view'));

const activeTab = ref('day-book');
const loading = ref(false);
const error = ref<unknown>(null);

const fromDate = ref('');
const toDate = ref('');
const methodFilter = ref('');
const statusFilter = ref('');
const search = ref('');
const batchFilter = ref('');
const sessionFilter = ref('');
const asOn = ref('');

const methodOptions = [
  { value: '', label: t('All methods') },
  ...['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'CHEQUE', 'DD', 'OTHER'].map((value) => ({ value, label: t(value.replaceAll('_', ' ')) })),
];
const drawerStatusOptions = [
  { value: '', label: t('All statuses') },
  ...['OPEN', 'CLOSED'].map((value) => ({ value, label: t(value) })),
];
const registerStatusOptions = [
  { value: '', label: t('All statuses') },
  ...['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'PAID'].map((value) => ({ value, label: t(value) })),
];

const batches = ref<Batch[]>([]);
const sessions = ref<{ id: number; label: string }[]>([]);
const batchOptions = computed(() => [
  { value: '', label: t('All batches') },
  ...batches.value.map((b) => ({ value: String(b.id), label: `${b.batch_code} — ${b.trade_name}` })),
]);
const sessionOptions = computed(() => [
  { value: '', label: t('All sessions') },
  ...sessions.value.map((s) => ({ value: String(s.id), label: s.label })),
]);

const dayBook = ref<FeeReportDayBook | null>(null);
const headWise = ref<FeeReportHeadWise | null>(null);
const outstanding = ref<FeeReportOutstanding | null>(null);
const defaulters = ref<FeeReportDefaulters | null>(null);
const reconciliation = ref<FeeReportDrawerReconciliation | null>(null);
const register = ref<FeeReportWaiverRefundRegister | null>(null);

function resetResult(): void {
  dayBook.value = null;
  headWise.value = null;
  outstanding.value = null;
  defaulters.value = null;
  reconciliation.value = null;
  register.value = null;
}

async function loadOptions(): Promise<void> {
  if (!auth.activeOrgId || !instituteId.value) return;
  try {
    const [batchResult, sessionResult] = await Promise.all([
      api.listBatches(auth.activeOrgId, instituteId.value),
      api.listAcademicSessions(),
    ]);
    batches.value = batchResult.batches;
    sessions.value = sessionResult.sessions ? sessionResult.sessions.map((s) => ({ id: s.id, label: s.label })) : [];
  } catch {
    // Filters stay optional.
  }
}

async function load(): Promise<void> {
  error.value = null;
  if (!auth.activeOrgId || !canView.value) return;
  resetResult();
  loading.value = true;
  try {
    const orgId = auth.activeOrgId;
    const instId = instituteId.value;
    if (activeTab.value === 'day-book' && instId !== null) {
      dayBook.value = await api.feeDayBook(orgId, instId, {
        date_from: fromDate.value || undefined,
        date_to: toDate.value || undefined,
        payment_method: methodFilter.value || undefined,
      });
    } else if (activeTab.value === 'head-wise') {
      headWise.value = await api.feeHeadWiseCollection(orgId, {
        institute_id: instId ?? undefined,
        date_from: fromDate.value || undefined,
        date_to: toDate.value || undefined,
      });
    } else if (activeTab.value === 'outstanding' && instId !== null) {
      outstanding.value = await api.feeOutstanding(orgId, instId, {
        batch_id: batchFilter.value ? Number(batchFilter.value) : undefined,
        session_id: sessionFilter.value ? Number(sessionFilter.value) : undefined,
        q: search.value.trim() || undefined,
      });
    } else if (activeTab.value === 'defaulters' && instId !== null) {
      defaulters.value = await api.feeDefaulters(orgId, instId, {
        as_on: asOn.value || undefined,
        batch_id: batchFilter.value ? Number(batchFilter.value) : undefined,
        session_id: sessionFilter.value ? Number(sessionFilter.value) : undefined,
        q: search.value.trim() || undefined,
      });
    } else if (activeTab.value === 'reconciliation' && instId !== null) {
      reconciliation.value = await api.feeDrawerReconciliation(orgId, instId, {
        date_from: fromDate.value || undefined,
        date_to: toDate.value || undefined,
        status: statusFilter.value || undefined,
      });
    } else if (activeTab.value === 'register') {
      register.value = await api.feeWaiverRefundRegister(orgId, {
        institute_id: instId ?? undefined,
        status: statusFilter.value || undefined,
        date_from: fromDate.value || undefined,
        date_to: toDate.value || undefined,
      });
    }
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

async function switchTab(): Promise<void> {
  fromDate.value = '';
  toDate.value = '';
  methodFilter.value = '';
  statusFilter.value = '';
  search.value = '';
  batchFilter.value = '';
  sessionFilter.value = '';
  asOn.value = '';
  await load();
}

function methodLabel(value: string): string {
  return t(value.replaceAll('_', ' '));
}

type Row = (string | number | null | undefined)[];

/** The rows of the open report as a table for Excel; null while there is nothing to save. */
const sheet = computed<Row[] | null>(() => {
  const student = (r: { student_name?: string | null; student_code?: string | null }) => [r.student_name, r.student_code];
  const rows = ((): Row[] => {
    if (dayBook.value) {
      return [
        [t('Type'), t('Number'), t('Student'), t('Student code'), t('Amount'), t('Method'), t('Reference number'), t('Date')],
        ...dayBook.value.payments.map((p) => [t('Payment'), p.payment_number, ...student(p), p.amount, methodLabel(p.payment_method), p.reference_number, formatDate(p.payment_date)]),
        ...dayBook.value.refunds.map((r) => [t('Refund'), r.refund_number, ...student(r), r.amount, methodLabel(r.refund_method), r.reference_number, formatDate(r.refunded_at)]),
      ];
    }
    if (headWise.value) {
      return [
        [t('Institute'), t('MIS code'), t('Fee head'), t('Payments'), t('Collected amount')],
        ...headWise.value.rows.map((r) => [r.institute_name, r.mis_code, r.head_name, r.payment_count, r.collected_amount]),
      ];
    }
    const accounts = outstanding.value?.rows ?? defaulters.value?.defaulters;
    if (accounts) {
      return [
        [t('Student'), t('Student code'), t('Mobile'), t('Batch'), t('Trade'), t('Balance'), t('Next due')],
        ...accounts.map((r) => [...student(r), r.mobile, r.batch_code, r.trade_name, r.balance, formatDate(r.next_due_date)]),
      ];
    }
    if (reconciliation.value) {
      return [
        [t('Opened by'), t('Opened at'), t('Cash in'), t('Cash out'), t('Expected balance'), t('Actual balance'), t('Difference'), t('Status')],
        ...reconciliation.value.drawers.map((d) => [d.opened_by_name, formatDate(d.opened_at), d.cash_in, d.cash_out, d.expected_closing_balance, d.actual_closing_balance, d.difference_amount, t(d.status)]),
      ];
    }
    if (register.value) {
      return [
        [t('Type'), t('Number'), t('Institute'), t('Student'), t('Student code'), t('Amount'), t('Status'), t('Date')],
        ...register.value.waivers.map((r) => [t('Waiver'), r.waiver_number, r.institute_name, ...student(r), r.amount, t(r.status), formatDate(r.created_at)]),
        ...register.value.refunds.map((r) => [t('Refund'), r.refund_number, r.institute_name, ...student(r), r.amount, t(r.status), formatDate(r.created_at)]),
      ];
    }
    return [];
  })();
  return rows.length > 1 ? rows : null;
});

function saveCsv(): void {
  if (sheet.value) downloadCsv(`${activeTab.value}-${indianToday()}.csv`, sheet.value);
}

onMounted(async () => {
  await loadOptions();
  await load();
});

watch(activeTab, () => {
  void switchTab();
});

watch(
  () => [auth.activeOrgId, auth.activeInstituteId],
  () => {
    void loadOptions();
    void load();
  },
);
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('Fee reports') }}</h1>
        <p class="m-0 mt-1">{{ auth.activeInstitute?.official_name ?? t('No institute selected') }}</p>
      </div>
      <Button v-if="sheet" severity="secondary" :label="t('Download CSV')" @click="saveCsv" />
    </div>

    <Card v-if="!canView">
      <template #content>
        <p class="m-0">{{ t('You do not have permission to view fee reports.') }}</p>
      </template>
    </Card>

    <template v-else>
      <FormAlert :error="error" />
      <Tabs v-model:value="activeTab">
        <TabList>
          <Tab value="day-book">{{ t('Day book') }}</Tab>
          <Tab value="head-wise">{{ t('Head-wise collection') }}</Tab>
          <Tab value="outstanding">{{ t('Outstanding') }}</Tab>
          <Tab value="defaulters">{{ t('Defaulters') }}</Tab>
          <Tab value="reconciliation">{{ t('Drawer reconciliation') }}</Tab>
          <Tab value="register">{{ t('Waiver / refund register') }}</Tab>
        </TabList>
        <TabPanels>
          <TabPanel value="day-book">
            <div class="flex flex-column gap-3">
              <p v-if="instituteId === null" class="m-0">{{ t('Select an institute in the header to view this report.') }}</p>
              <template v-else>
                <form class="flex flex-wrap align-items-end gap-2" @submit.prevent="load">
                  <div class="field m-0">
                    <label for="db-from" class="text-sm">{{ t('From date') }}</label>
                    <InputText id="db-from" v-model="fromDate" type="date" />
                  </div>
                  <div class="field m-0">
                    <label for="db-to" class="text-sm">{{ t('To date') }}</label>
                    <InputText id="db-to" v-model="toDate" type="date" />
                  </div>
                  <div class="field m-0">
                    <label for="db-method" class="text-sm">{{ t('Payment method') }}</label>
                    <Select v-model="methodFilter" input-id="db-method" :options="methodOptions" :placeholder="methodOptions[0]?.label" option-label="label" option-value="value" />
                  </div>
                  <Button type="submit" :label="loading ? t('Loading…') : t('Run report')" :disabled="loading" />
                </form>
                <template v-if="dayBook">
                  <div class="grid">
                    <div class="col-12 md:col-4"><span class="text-sm">{{ t('Collected') }}:</span> <span class="font-semibold">{{ dayBook.totals.collected }}</span></div>
                    <div class="col-12 md:col-4"><span class="text-sm">{{ t('Refunded') }}:</span> {{ dayBook.totals.refunded }}</div>
                    <div class="col-12 md:col-4"><span class="text-sm">{{ t('Net') }}:</span> {{ dayBook.totals.net }}</div>
                  </div>
                  <DataTable :value="dayBook.collectionsByMode">
                    <Column :header="t('Mode')"><template #body="{ data }">{{ methodLabel(data.payment_method) }}</template></Column>
                    <Column :header="t('Payments')"><template #body="{ data }">{{ data.payment_count }}</template></Column>
                    <Column :header="t('Amount')"><template #body="{ data }">{{ data.total_amount }}</template></Column>
                  </DataTable>
                  <h3 class="m-0">{{ t('Payments') }}</h3>
                  <p v-if="dayBook.payments.length === 0" class="m-0">{{ t('No payments in this period.') }}</p>
                  <DataTable v-else :value="dayBook.payments" paginator :rows="25" :always-show-paginator="false">
                    <Column :header="t('Payment number')"><template #body="{ data }"><code>{{ data.payment_number }}</code></template></Column>
                    <Column :header="t('Student')"><template #body="{ data }">{{ data.student_name }} ({{ data.student_code }})</template></Column>
                    <Column :header="t('Amount')"><template #body="{ data }">{{ data.amount }}</template></Column>
                    <Column :header="t('Method')"><template #body="{ data }">{{ methodLabel(data.payment_method) }}<div v-if="data.reference_number"><small>{{ data.reference_number }}</small></div></template></Column>
                    <Column :header="t('Collected by')"><template #body="{ data }">{{ data.collected_by_name }}</template></Column>
                    <Column :header="t('Date')"><template #body="{ data }">{{ formatDate(data.payment_date) }}</template></Column>
                  </DataTable>
                  <h3 class="m-0">{{ t('Refunds') }}</h3>
                  <p v-if="dayBook.refunds.length === 0" class="m-0">{{ t('No refunds in this period.') }}</p>
                  <DataTable v-else :value="dayBook.refunds" paginator :rows="25" :always-show-paginator="false">
                    <Column :header="t('Refund number')"><template #body="{ data }"><code>{{ data.refund_number }}</code></template></Column>
                    <Column :header="t('Student')"><template #body="{ data }">{{ data.student_name ?? '—' }}</template></Column>
                    <Column :header="t('Amount')"><template #body="{ data }">{{ data.amount }}</template></Column>
                    <Column :header="t('Method')"><template #body="{ data }">{{ methodLabel(data.refund_method) }}</template></Column>
                    <Column :header="t('Date')"><template #body="{ data }">{{ formatDate(data.refunded_at) }}</template></Column>
                  </DataTable>
                </template>
              </template>
            </div>
          </TabPanel>

          <TabPanel value="head-wise">
            <div class="flex flex-column gap-3">
              <form class="flex flex-wrap align-items-end gap-2" @submit.prevent="load">
                <div class="field m-0">
                  <label for="hw-from" class="text-sm">{{ t('From date') }}</label>
                  <InputText id="hw-from" v-model="fromDate" type="date" />
                </div>
                <div class="field m-0">
                  <label for="hw-to" class="text-sm">{{ t('To date') }}</label>
                  <InputText id="hw-to" v-model="toDate" type="date" />
                </div>
                <Button type="submit" :label="loading ? t('Loading…') : t('Run report')" :disabled="loading" />
              </form>
              <template v-if="headWise">
                <p class="m-0"><span class="text-sm">{{ t('Total collected') }}:</span> <span class="font-semibold">{{ headWise.totalCollected }}</span></p>
                <p v-if="headWise.rows.length === 0" class="m-0">{{ t('No collection in this period.') }}</p>
                <DataTable v-else :value="headWise.rows" paginator :rows="25" :always-show-paginator="false">
                  <Column :header="t('Institute')"><template #body="{ data }">{{ data.institute_name }} ({{ data.mis_code }})</template></Column>
                  <Column :header="t('Fee head')"><template #body="{ data }">{{ data.head_code }} — {{ data.head_name }}</template></Column>
                  <Column :header="t('Payments')"><template #body="{ data }">{{ data.payment_count }}</template></Column>
                  <Column :header="t('Collected amount')"><template #body="{ data }">{{ data.collected_amount }}</template></Column>
                </DataTable>
              </template>
            </div>
          </TabPanel>

          <TabPanel value="outstanding">
            <div class="flex flex-column gap-3">
              <p v-if="instituteId === null" class="m-0">{{ t('Select an institute in the header to view this report.') }}</p>
              <template v-else>
                <form class="flex flex-wrap align-items-end gap-2" @submit.prevent="load">
                  <div class="field m-0">
                    <label for="os-session" class="text-sm">{{ t('Session') }}</label>
                    <Select v-model="sessionFilter" input-id="os-session" :options="sessionOptions" :placeholder="sessionOptions[0]?.label" option-label="label" option-value="value" />
                  </div>
                  <div class="field m-0">
                    <label for="os-batch" class="text-sm">{{ t('Batch') }}</label>
                    <Select v-model="batchFilter" input-id="os-batch" :options="batchOptions" :placeholder="batchOptions[0]?.label" option-label="label" option-value="value" />
                  </div>
                  <div class="field m-0">
                    <label for="os-q" class="text-sm">{{ t('Search') }}</label>
                    <InputText id="os-q" v-model="search" :placeholder="t('Student, code, mobile or batch')" />
                  </div>
                  <Button type="submit" :label="loading ? t('Loading…') : t('Run report')" :disabled="loading" />
                </form>
                <template v-if="outstanding">
                  <p class="m-0"><span class="text-sm">{{ t('Total outstanding') }}:</span> <span class="font-semibold">{{ outstanding.totalOutstanding }}</span></p>
                  <h3 class="m-0">{{ t('By session') }}</h3>
                  <DataTable :value="outstanding.bySession">
                    <Column :header="t('Session')"><template #body="{ data }">{{ data.session_label }}</template></Column>
                    <Column :header="t('Accounts')"><template #body="{ data }">{{ data.account_count }}</template></Column>
                    <Column :header="t('Outstanding amount')"><template #body="{ data }">{{ data.outstanding_amount }}</template></Column>
                  </DataTable>
                  <h3 class="m-0">{{ t('By batch') }}</h3>
                  <DataTable :value="outstanding.byBatch">
                    <Column :header="t('Batch')"><template #body="{ data }">{{ data.batch_code }}</template></Column>
                    <Column :header="t('Accounts')"><template #body="{ data }">{{ data.account_count }}</template></Column>
                    <Column :header="t('Outstanding amount')"><template #body="{ data }">{{ data.outstanding_amount }}</template></Column>
                  </DataTable>
                  <h3 class="m-0">{{ t('Fee accounts') }}</h3>
                  <p v-if="outstanding.rows.length === 0" class="m-0">{{ t('No outstanding fee accounts.') }}</p>
                  <DataTable v-else :value="outstanding.rows" paginator :rows="25" :always-show-paginator="false">
                    <Column :header="t('Student')"><template #body="{ data }">{{ data.student_name }} ({{ data.student_code }})</template></Column>
                    <Column :header="t('Batch')"><template #body="{ data }">{{ data.batch_code }}</template></Column>
                    <Column :header="t('Trade')"><template #body="{ data }">{{ data.trade_name }}</template></Column>
                    <Column :header="t('Balance')"><template #body="{ data }">{{ data.balance }}</template></Column>
                    <Column :header="t('Next due')"><template #body="{ data }">{{ formatDate(data.next_due_date) }}</template></Column>
                  </DataTable>
                </template>
              </template>
            </div>
          </TabPanel>

          <TabPanel value="defaulters">
            <div class="flex flex-column gap-3">
              <p v-if="instituteId === null" class="m-0">{{ t('Select an institute in the header to view this report.') }}</p>
              <template v-else>
                <form class="flex flex-wrap align-items-end gap-2" @submit.prevent="load">
                  <div class="field m-0">
                    <label for="df-as-on" class="text-sm">{{ t('As on date') }}</label>
                    <InputText id="df-as-on" v-model="asOn" type="date" />
                  </div>
                  <div class="field m-0">
                    <label for="df-session" class="text-sm">{{ t('Session') }}</label>
                    <Select v-model="sessionFilter" input-id="df-session" :options="sessionOptions" :placeholder="sessionOptions[0]?.label" option-label="label" option-value="value" />
                  </div>
                  <div class="field m-0">
                    <label for="df-batch" class="text-sm">{{ t('Batch') }}</label>
                    <Select v-model="batchFilter" input-id="df-batch" :options="batchOptions" :placeholder="batchOptions[0]?.label" option-label="label" option-value="value" />
                  </div>
                  <div class="field m-0">
                    <label for="df-q" class="text-sm">{{ t('Search') }}</label>
                    <InputText id="df-q" v-model="search" :placeholder="t('Student, code, mobile or batch')" />
                  </div>
                  <Button type="submit" :label="loading ? t('Loading…') : t('Run report')" :disabled="loading" />
                </form>
                <template v-if="defaulters">
                  <p class="m-0">
                    <span class="text-sm">{{ t('Defaulters') }}:</span> <span class="font-semibold">{{ defaulters.count }}</span>
                    · <span class="text-sm">{{ t('Total outstanding') }}:</span> <span class="font-semibold">{{ defaulters.totalOutstanding }}</span>
                  </p>
                  <p v-if="defaulters.defaulters.length === 0" class="m-0">{{ t('No defaulters found.') }}</p>
                  <DataTable v-else :value="defaulters.defaulters" paginator :rows="25" :always-show-paginator="false">
                    <Column :header="t('Student')"><template #body="{ data }">{{ data.student_name }} ({{ data.student_code }})</template></Column>
                    <Column :header="t('Mobile')"><template #body="{ data }">{{ data.mobile }}</template></Column>
                    <Column :header="t('Batch')"><template #body="{ data }">{{ data.batch_code }}</template></Column>
                    <Column :header="t('Balance')"><template #body="{ data }">{{ data.balance }}</template></Column>
                    <Column :header="t('Next due')"><template #body="{ data }">{{ formatDate(data.next_due_date) }}</template></Column>
                    <Column :header="t('Overdue days')"><template #body="{ data }">{{ data.overdue_days ?? '—' }}</template></Column>
                  </DataTable>
                </template>
              </template>
            </div>
          </TabPanel>

          <TabPanel value="reconciliation">
            <div class="flex flex-column gap-3">
              <p v-if="instituteId === null" class="m-0">{{ t('Select an institute in the header to view this report.') }}</p>
              <template v-else>
                <form class="flex flex-wrap align-items-end gap-2" @submit.prevent="load">
                  <div class="field m-0">
                    <label for="rc-from" class="text-sm">{{ t('From date') }}</label>
                    <InputText id="rc-from" v-model="fromDate" type="date" />
                  </div>
                  <div class="field m-0">
                    <label for="rc-to" class="text-sm">{{ t('To date') }}</label>
                    <InputText id="rc-to" v-model="toDate" type="date" />
                  </div>
                  <div class="field m-0">
                    <label for="rc-status" class="text-sm">{{ t('Status') }}</label>
                    <Select v-model="statusFilter" input-id="rc-status" :options="drawerStatusOptions" :placeholder="drawerStatusOptions[0]?.label" option-label="label" option-value="value" />
                  </div>
                  <Button type="submit" :label="loading ? t('Loading…') : t('Run report')" :disabled="loading" />
                </form>
                <template v-if="reconciliation">
                  <div class="grid">
                    <div class="col-12 md:col-3"><span class="text-sm">{{ t('Cash in') }}:</span> {{ reconciliation.totals.cash_in }}</div>
                    <div class="col-12 md:col-3"><span class="text-sm">{{ t('Cash out') }}:</span> {{ reconciliation.totals.cash_out }}</div>
                    <div class="col-12 md:col-3"><span class="text-sm">{{ t('Expected balance') }}:</span> {{ reconciliation.totals.expected_closing_balance }}</div>
                    <div class="col-12 md:col-3"><span class="text-sm">{{ t('Difference') }}:</span> {{ reconciliation.totals.difference_amount }}</div>
                  </div>
                  <p v-if="reconciliation.drawers.length === 0" class="m-0">{{ t('No cash drawer sessions found.') }}</p>
                  <DataTable v-else :value="reconciliation.drawers" paginator :rows="25" :always-show-paginator="false">
                    <Column :header="t('Opened by')"><template #body="{ data }">{{ data.opened_by_name }}</template></Column>
                    <Column :header="t('Opened at')"><template #body="{ data }">{{ formatDate(data.opened_at) }}</template></Column>
                    <Column :header="t('Cash in')"><template #body="{ data }">{{ data.cash_in }}</template></Column>
                    <Column :header="t('Cash out')"><template #body="{ data }">{{ data.cash_out }}</template></Column>
                    <Column :header="t('Expected balance')"><template #body="{ data }">{{ data.expected_closing_balance }}</template></Column>
                    <Column :header="t('Actual balance')"><template #body="{ data }">{{ data.actual_closing_balance ?? '—' }}</template></Column>
                    <Column :header="t('Difference')"><template #body="{ data }">{{ data.difference_amount ?? '—' }}</template></Column>
                    <Column :header="t('Status')"><template #body="{ data }"><Tag :value="t(data.status)" :severity="data.status === 'OPEN' ? 'success' : 'secondary'" /></template></Column>
                  </DataTable>
                </template>
              </template>
            </div>
          </TabPanel>

          <TabPanel value="register">
            <div class="flex flex-column gap-3">
              <form class="flex flex-wrap align-items-end gap-2" @submit.prevent="load">
                <div class="field m-0">
                  <label for="rg-status" class="text-sm">{{ t('Status') }}</label>
                  <Select v-model="statusFilter" input-id="rg-status" :options="registerStatusOptions" :placeholder="registerStatusOptions[0]?.label" option-label="label" option-value="value" />
                </div>
                <div class="field m-0">
                  <label for="rg-from" class="text-sm">{{ t('From date') }}</label>
                  <InputText id="rg-from" v-model="fromDate" type="date" />
                </div>
                <div class="field m-0">
                  <label for="rg-to" class="text-sm">{{ t('To date') }}</label>
                  <InputText id="rg-to" v-model="toDate" type="date" />
                </div>
                <Button type="submit" :label="loading ? t('Loading…') : t('Run report')" :disabled="loading" />
              </form>
              <template v-if="register">
                <div class="grid">
                  <div class="col-12 md:col-6"><span class="text-sm">{{ t('Approved waivers') }}:</span> <span class="font-semibold">{{ register.totals.approvedWaiverAmount }}</span></div>
                  <div class="col-12 md:col-6"><span class="text-sm">{{ t('Paid refunds') }}:</span> <span class="font-semibold">{{ register.totals.paidRefundAmount }}</span></div>
                </div>
                <h3 class="m-0">{{ t('Waivers') }}</h3>
                <p v-if="register.waivers.length === 0" class="m-0">{{ t('No waivers found.') }}</p>
                <DataTable v-else :value="register.waivers" paginator :rows="25" :always-show-paginator="false">
                  <Column :header="t('Number')"><template #body="{ data }"><code>{{ data.waiver_number }}</code></template></Column>
                  <Column :header="t('Institute')"><template #body="{ data }">{{ data.institute_name ?? '—' }}</template></Column>
                  <Column :header="t('Student')"><template #body="{ data }">{{ data.student_name }} ({{ data.student_code }})</template></Column>
                  <Column :header="t('Amount')"><template #body="{ data }">{{ data.amount }}</template></Column>
                  <Column :header="t('Status')"><template #body="{ data }"><Tag :value="t(data.status)" /></template></Column>
                  <Column :header="t('Date')"><template #body="{ data }">{{ formatDate(data.created_at) }}</template></Column>
                </DataTable>
                <h3 class="m-0">{{ t('Refunds') }}</h3>
                <p v-if="register.refunds.length === 0" class="m-0">{{ t('No refunds found.') }}</p>
                <DataTable v-else :value="register.refunds" paginator :rows="25" :always-show-paginator="false">
                  <Column :header="t('Number')"><template #body="{ data }"><code>{{ data.refund_number }}</code></template></Column>
                  <Column :header="t('Institute')"><template #body="{ data }">{{ data.institute_name ?? '—' }}</template></Column>
                  <Column :header="t('Student')"><template #body="{ data }">{{ data.student_name }} ({{ data.student_code }})</template></Column>
                  <Column :header="t('Amount')"><template #body="{ data }">{{ data.amount }}</template></Column>
                  <Column :header="t('Method')"><template #body="{ data }">{{ methodLabel(data.refund_method) }}</template></Column>
                  <Column :header="t('Status')"><template #body="{ data }"><Tag :value="t(data.status)" /></template></Column>
                  <Column :header="t('Date')"><template #body="{ data }">{{ formatDate(data.created_at) }}</template></Column>
                </DataTable>
              </template>
            </div>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </template>
  </section>
</template>
