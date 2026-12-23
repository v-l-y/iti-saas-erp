<script setup lang="ts">
import { vReveal } from '../reveal';
import { t } from '../i18n';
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
import { CODE_MESSAGES } from '../api/errors';
import type { Batch, Enrollment, FeeAccount, FeeAccountDetail, FeeHead, FeeSettlement } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import ListPager from '../components/ListPager.vue';
import { useAuthStore } from '../stores/auth';
import { formatDate } from '../format';

const auth = useAuthStore();

const instituteId = computed(() => auth.activeInstituteId);
const canView = computed(() => instituteId.value !== null && auth.canInInstitute('fees.view', instituteId.value));
const canManage = computed(() => instituteId.value !== null && auth.canInInstitute('fees.manage', instituteId.value));

const canApprove = computed(() => instituteId.value !== null && auth.canInInstitute('fees.approve', instituteId.value));

const PAGE_SIZE = 25;
const accounts = ref<FeeAccount[]>([]);
const total = ref(0);
const offset = ref(0);
const loading = ref(false);
const error = ref<unknown>(null);
const success = ref('');
const search = ref('');
const statusFilter = ref('');
const outstandingOnly = ref(false);
const statusOptions = [
  { value: '', label: t('All statuses') },
  ...['OPEN', 'CLOSED'].map((s) => ({ value: s, label: t(s) })),
];

const feeHeads = ref<FeeHead[]>([]);
const enrollments = ref<Enrollment[]>([]);
const batches = ref<Batch[]>([]);

const selected = ref<FeeAccount | null>(null);
const detail = ref<FeeAccountDetail | null>(null);
const detailError = ref<unknown>(null);
const detailLoading = ref(false);
const working = ref(false);

const chargeHeadId = ref('');
const chargeType = ref('MISC');
const chargeAmount = ref('');
const chargeDescription = ref('');
const chargeYear = ref('1');
const dueDate = ref('');
const dueReason = ref('');
const showBatchDue = ref(false);
const batchDue = ref({ batchId: '', date: '', reason: '' });
const batchDueError = ref<unknown>(null);

const settlement = ref<FeeSettlement | null>(null);
const settlementError = ref<unknown>(null);
const refundMethod = ref('CASH');
const refundMethodOptions = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'].map((value) => ({ value, label: t(value.replaceAll('_', ' ')) }));

const showOpen = ref(false);
const openError = ref<unknown>(null);
const openEnrollmentId = ref('');
const openReason = ref('');

const showConfirm = ref(false);
const confirmBatchId = ref('');
const confirmCourseYear = ref('2');
const confirmStart = ref('');
const confirmEnd = ref('');
const confirmError = ref<unknown>(null);

const headOptions = computed(() =>
  feeHeads.value.filter((h) => h.status === 'ACTIVE').map((h) => ({ value: String(h.id), label: `${h.head_code} — ${h.head_name}` })),
);
const chargeTypeOptions = [
  { value: 'MISC', label: t('Miscellaneous') },
  { value: 'LATE_FINE', label: t('Late fine') },
];
const yearOptions = [
  { value: '1', label: t('Year {n}', { n: 1 }) },
  { value: '2', label: t('Year {n}', { n: 2 }) },
];
const enrollmentOptions = computed(() =>
  enrollments.value
    .filter((e) => e.fee_account_id === null && ['PROVISIONAL', 'ACTIVE', 'COMPLETED'].includes(e.status))
    .map((e) => ({ value: String(e.id), label: `${e.student_name} (${e.student_code}) — ${e.batch_code}` })),
);
const batchOptions = computed(() => batches.value.map((b) => ({ value: String(b.id), label: `${b.batch_code} — ${b.trade_name}` })));

async function load(from = offset.value): Promise<void> {
  error.value = null;
  if (!auth.activeOrgId || !canView.value || instituteId.value === null) {
    accounts.value = [];
    return;
  }
  loading.value = true;
  try {
    const result = await api.listFeeAccounts(auth.activeOrgId, instituteId.value, {
      q: search.value.trim() || undefined,
      account_status: statusFilter.value || undefined,
      outstanding_only: outstandingOnly.value ? 'true' : undefined,
      offset: from || undefined,
    });
    accounts.value = result.feeAccounts;
    // The last row of the last page is gone (paid, or closed): show the page before it.
    if (from > 0 && result.feeAccounts.length === 0) return await load(Math.max(0, from - PAGE_SIZE));
    total.value = result.total;
    offset.value = from;
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

async function loadOptions(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  try {
    const [headResult, enrollmentResult, batchResult] = await Promise.all([
      api.listFeeHeads(auth.activeOrgId, { institute_id: instituteId.value }),
      api.listEnrollments(auth.activeOrgId, instituteId.value),
      api.listBatches(auth.activeOrgId, instituteId.value),
    ]);
    feeHeads.value = headResult.feeHeads;
    enrollments.value = enrollmentResult.enrollments;
    batches.value = batchResult.batches;
  } catch {
    // Keep the list usable; API validates again.
  }
}

async function openAccount(account: FeeAccount): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  selected.value = account;
  detail.value = null;
  detailError.value = null;
  settlement.value = null;
  settlementError.value = null;
  detailLoading.value = true;
  chargeHeadId.value = '';
  chargeType.value = 'MISC';
  chargeAmount.value = '';
  chargeDescription.value = '';
  chargeYear.value = '1';
  dueDate.value = account.next_due_date ?? '';
  dueReason.value = '';
  try {
    const result = await api.getFeeAccount(auth.activeOrgId, instituteId.value, account.id);
    detail.value = result;
  } catch (err) {
    detailError.value = err;
  } finally {
    detailLoading.value = false;
  }
}

async function loadSettlement(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null || !detail.value) return;
  settlementError.value = null;
  refundMethod.value = 'CASH';
  working.value = true;
  try {
    settlement.value = (await api.getFeeSettlement(auth.activeOrgId, instituteId.value, detail.value.account.id)).settlement;
  } catch (err) {
    settlementError.value = err;
  } finally {
    working.value = false;
  }
}

async function settle(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null || !detail.value) return;
  settlementError.value = null;
  working.value = true;
  try {
    const result = await api.settleFeeAccount(auth.activeOrgId, instituteId.value, detail.value.account.id, { refund_method: refundMethod.value });
    success.value = result.feeRefundId === null
      ? t('Account settled. No refund; still due: {amount}', { amount: result.due_amount })
      : t('Refund of {amount} approved. The accountant can now pay it from Fee approvals.', { amount: result.refund_amount });
    await load();
    await openAccount(detail.value.account);
  } catch (err) {
    settlementError.value = err;
  } finally {
    working.value = false;
  }
}

async function addCharge(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null || !detail.value) return;
  detailError.value = null;
  if (!chargeHeadId.value || !chargeAmount.value.trim() || !chargeDescription.value.trim()) {
    detailError.value = new Error(t('Choose a fee head and enter amount and description.'));
    return;
  }
  working.value = true;
  try {
    await api.addFeeCharge(auth.activeOrgId, instituteId.value, detail.value.account.id, {
      fee_head_id: Number(chargeHeadId.value),
      charge_type: chargeType.value as 'MISC' | 'LATE_FINE',
      amount: Number(chargeAmount.value),
      course_year: chargeYear.value === '2' ? 2 : 1,
      description: chargeDescription.value.trim(),
    });
    success.value = t('Charge added.');
    await load();
    await openAccount(detail.value.account);
  } catch (err) {
    detailError.value = err;
  } finally {
    working.value = false;
  }
}

async function postYear2(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null || !detail.value) return;
  detailError.value = null;
  working.value = true;
  try {
    const result = await api.postYear2Charges(auth.activeOrgId, instituteId.value, detail.value.account.id);
    success.value = t('Year 2 charges posted: {n} items, {amount}', { n: result.posted, amount: result.chargedAmount });
    await load();
    await openAccount(detail.value.account);
  } catch (err) {
    detailError.value = err;
  } finally {
    working.value = false;
  }
}

async function saveDueDate(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null || !detail.value) return;
  detailError.value = null;
  if (!dueReason.value.trim()) {
    detailError.value = new Error(t('Enter a reason.'));
    return;
  }
  working.value = true;
  try {
    await api.updateFeeDueDate(auth.activeOrgId, instituteId.value, detail.value.account.id, {
      next_due_date: dueDate.value || null,
      reason: dueReason.value.trim(),
    });
    success.value = t('Due date updated.');
    await load();
    await openAccount(detail.value.account);
  } catch (err) {
    detailError.value = err;
  } finally {
    working.value = false;
  }
}

async function openAccountForm(): Promise<void> {
  showOpen.value = !showOpen.value;
  openError.value = null;
  if (!showOpen.value) return;
  openEnrollmentId.value = '';
  openReason.value = '';
  await loadOptions();
}

async function openAccountSubmit(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  openError.value = null;
  if (!openEnrollmentId.value) {
    openError.value = new Error(t('Choose an enrollment.'));
    return;
  }
  working.value = true;
  try {
    const result = await api.openFeeAccount(auth.activeOrgId, instituteId.value, {
      enrollment_id: Number(openEnrollmentId.value),
      opening_reason: openReason.value.trim() || undefined,
    });
    success.value = t('Fee account opened; charges {amount}.', { amount: result.chargedAmount });
    showOpen.value = false;
    await load();
  } catch (err) {
    openError.value = err;
  } finally {
    working.value = false;
  }
}

async function openConfirmForm(): Promise<void> {
  showConfirm.value = !showConfirm.value;
  confirmError.value = null;
  if (!showConfirm.value) return;
  confirmBatchId.value = '';
  confirmCourseYear.value = '2';
  confirmStart.value = '';
  confirmEnd.value = '';
  await loadOptions();
}

async function confirmYear(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  confirmError.value = null;
  if (!confirmBatchId.value) {
    confirmError.value = new Error(t('Choose a batch.'));
    return;
  }
  working.value = true;
  try {
    const result = await api.confirmBatchCourseYear(auth.activeOrgId, instituteId.value, Number(confirmBatchId.value), Number(confirmCourseYear.value), {
      training_start_date: confirmStart.value || undefined,
      expected_end_date: confirmEnd.value || undefined,
    });
    success.value = t('Course year confirmed: {ok} of {total} accounts, {n} charges posted.', {
      ok: result.succeededItems,
      total: result.totalItems,
      n: result.postedCharges,
    });
    showConfirm.value = false;
    await load();
  } catch (err) {
    confirmError.value = err;
  } finally {
    working.value = false;
  }
}

async function openBatchDueForm(): Promise<void> {
  showBatchDue.value = !showBatchDue.value;
  batchDueError.value = null;
  if (!showBatchDue.value) return;
  batchDue.value = { batchId: '', date: '', reason: '' };
  await loadOptions();
}

async function saveBatchDue(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  batchDueError.value = null;
  const { batchId, date, reason } = batchDue.value;
  if (!batchId || !date || !reason.trim()) {
    batchDueError.value = new Error(t('Choose a batch, a due date and a reason.'));
    return;
  }
  working.value = true;
  try {
    const { updated } = await api.updateBatchFeeDueDate(auth.activeOrgId, instituteId.value, Number(batchId), { next_due_date: date, reason: reason.trim() });
    success.value = t('Due date set for {count} trainees with dues.', { count: updated });
    showBatchDue.value = false;
    await load();
  } catch (err) {
    batchDueError.value = err;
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
    selected.value = null;
    detail.value = null;
    showOpen.value = false;
    showConfirm.value = false;
    showBatchDue.value = false;
    void load(0);
  },
);
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('Fee accounts') }}</h1>
        <p class="m-0 mt-1">{{ auth.activeInstitute?.official_name ?? t('No institute selected') }}</p>
      </div>
      <div v-if="canManage && instituteId !== null" class="flex flex-wrap gap-2">
        <Button :label="showOpen ? t('Close form') : t('Open fee account')" @click="openAccountForm" />
        <Button severity="secondary" :label="showConfirm ? t('Close form') : t('Confirm course year')" @click="openConfirmForm" />
        <Button severity="secondary" :label="showBatchDue ? t('Close form') : t('Due date of a batch')" @click="openBatchDueForm" />
      </div>
    </div>

    <Card v-if="instituteId === null">
      <template #content>
        <p class="m-0">{{ t('Select an institute in the header to manage fee accounts.') }}</p>
      </template>
    </Card>

    <Card v-else-if="!canView">
      <template #content>
        <p class="m-0">{{ t('You do not have permission to view fee accounts for this institute.') }}</p>
      </template>
    </Card>

    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
      <FormAlert :error="error" />

      <Card v-if="showOpen && canManage">
        <template #title>{{ t('Open fee account') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <FormAlert :error="openError" />
            <p v-if="enrollmentOptions.length === 0" class="m-0">{{ t('No enrollment without a fee account.') }}</p>
            <form v-else class="grid formgrid" novalidate @submit.prevent="openAccountSubmit">
              <div class="field col-12 md:col-6">
                <label for="fa-enrollment">{{ t('Enrollment *') }}</label>
                <Select v-model="openEnrollmentId" input-id="fa-enrollment" filter :options="enrollmentOptions" option-label="label" option-value="value" :placeholder="t('Select enrollment')" />
              </div>
              <div class="field col-12 md:col-6">
                <label for="fa-reason">{{ t('Opening reason') }}</label>
                <InputText id="fa-reason" v-model="openReason" maxlength="255" fluid />
              </div>
              <div class="col-12 flex flex-wrap gap-2">
                <Button type="submit" :label="working ? t('Saving…') : t('Open fee account')" :disabled="working" />
                <Button type="button" severity="secondary" :label="t('Cancel')" @click="showOpen = false" />
              </div>
            </form>
          </div>
        </template>
      </Card>

      <Card v-if="showBatchDue && canManage">
        <template #title>{{ t('Due date of a batch') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <p class="m-0 text-sm">{{ t('For every trainee of the batch who still has dues. After this day they appear under defaulters, and the reminder goes out if it is switched on.') }}</p>
            <FormAlert :error="batchDueError" />
            <form class="grid formgrid" novalidate @submit.prevent="saveBatchDue">
              <div class="field col-12 md:col-4">
                <label for="bd-batch">{{ t('Batch *') }}</label>
                <Select v-model="batchDue.batchId" input-id="bd-batch" filter :options="batchOptions" option-label="label" option-value="value" :placeholder="t('Select batch')" />
              </div>
              <div class="field col-12 md:col-3">
                <label for="bd-date">{{ t('Next due date') }} *</label>
                <InputText id="bd-date" v-model="batchDue.date" type="date" fluid />
              </div>
              <div class="field col-12 md:col-5">
                <label for="bd-reason">{{ t('Reason *') }}</label>
                <InputText id="bd-reason" v-model="batchDue.reason" maxlength="500" fluid />
              </div>
              <div class="col-12 flex flex-wrap gap-2">
                <Button type="submit" :label="working ? t('Saving…') : t('Save')" :disabled="working" />
                <Button type="button" severity="secondary" :label="t('Cancel')" @click="showBatchDue = false" />
              </div>
            </form>
          </div>
        </template>
      </Card>

      <Card v-if="showConfirm && canManage">
        <template #title>{{ t('Confirm course year') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <p class="m-0 text-sm">{{ t('Confirms the course year and posts its charges to all open fee accounts of the batch.') }} {{ t('Confirming Year 2 also moves the trainees of the batch into Year 2.') }}</p>
            <FormAlert :error="confirmError" />
            <form class="grid formgrid" novalidate @submit.prevent="confirmYear">
              <div class="field col-12 md:col-4">
                <label for="cy-batch">{{ t('Batch *') }}</label>
                <Select v-model="confirmBatchId" input-id="cy-batch" filter :options="batchOptions" option-label="label" option-value="value" :placeholder="t('Select batch')" />
              </div>
              <div class="field col-12 md:col-4">
                <label for="cy-year">{{ t('Course year *') }}</label>
                <Select v-model="confirmCourseYear" input-id="cy-year" :options="yearOptions" option-label="label" option-value="value" />
              </div>
              <div class="field col-12 md:col-4">
                <label for="cy-start">{{ t('Training start date') }}</label>
                <InputText id="cy-start" v-model="confirmStart" type="date" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="cy-end">{{ t('Expected end date') }}</label>
                <InputText id="cy-end" v-model="confirmEnd" type="date" fluid />
              </div>
              <div class="col-12 flex flex-wrap gap-2">
                <Button type="submit" :label="working ? t('Saving…') : t('Confirm course year')" :disabled="working" />
                <Button type="button" severity="secondary" :label="t('Cancel')" @click="showConfirm = false" />
              </div>
            </form>
          </div>
        </template>
      </Card>

      <Card>
        <template #title>{{ t('Fee accounts') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <form class="flex flex-wrap align-items-end gap-2" @submit.prevent="load(0)">
              <div class="field m-0">
                <label for="fa-search" class="text-sm">{{ t('Search') }}</label>
                <InputText id="fa-search" v-model="search" :placeholder="t('Student, code, mobile or batch')" />
              </div>
              <div class="field m-0">
                <label for="fa-status" class="text-sm">{{ t('Status') }}</label>
                <Select v-model="statusFilter" input-id="fa-status" :options="statusOptions" :placeholder="statusOptions[0]?.label" option-label="label" option-value="value" />
              </div>
              <div class="flex align-items-center gap-2">
                <Checkbox v-model="outstandingOnly" input-id="fa-outstanding" binary />
                <label for="fa-outstanding">{{ t('Outstanding only') }}</label>
              </div>
              <Button type="submit" :label="t('Search')" />
            </form>
            <p v-if="loading && accounts.length === 0" class="m-0">{{ t('Loading…') }}</p>
            <p v-else-if="accounts.length === 0" class="m-0">{{ t('No fee accounts found.') }}</p>
            <DataTable v-else :value="accounts" selectionMode="single" :metaKeySelection="false" @row-select="(e) => openAccount(e.data)">
              <Column :header="t('Student')"><template #body="{ data }">{{ data.student_name }} ({{ data.student_code }})</template></Column>
              <Column :header="t('Batch')"><template #body="{ data }">{{ data.batch_code }}</template></Column>
              <Column :header="t('Trade')"><template #body="{ data }">{{ data.trade_name }}</template></Column>
              <Column :header="t('Session')"><template #body="{ data }">{{ data.session_label }}</template></Column>
              <Column :header="t('Structure')"><template #body="{ data }">{{ data.structure_code }} v{{ data.structure_version }}</template></Column>
              <Column :header="t('Balance')"><template #body="{ data }"><span class="font-semibold">{{ data.balance }}</span></template></Column>
              <Column :header="t('Next due')"><template #body="{ data }">{{ formatDate(data.next_due_date) }}</template></Column>
              <Column :header="t('Status')"><template #body="{ data }"><Tag :value="t(data.account_status)" :severity="data.account_status === 'OPEN' ? 'success' : 'secondary'" /></template></Column>
            </DataTable>
            <ListPager v-if="accounts.length > 0" :offset="offset" :count="accounts.length" :total="total" :page-size="PAGE_SIZE" :disabled="loading" @go="load" />
          </div>
        </template>
      </Card>

      <Card v-if="selected" v-reveal="selected.id">
        <template #title>
          <div class="flex flex-wrap align-items-center justify-content-between gap-2">
            <span>{{ t('Fee account') }} #{{ detail?.account.id ?? selected.id }}</span>
            <Button size="small" severity="secondary" :label="t('Close')" @click="selected = null" />
          </div>
        </template>
        <template #content>
          <div class="flex flex-column gap-3">
            <FormAlert :error="detailError" />
            <p v-if="detailLoading" class="m-0">{{ t('Loading…') }}</p>
            <template v-else-if="detail">
              <div class="grid">
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Student') }}:</span> {{ detail.account.student_name }} ({{ detail.account.student_code }})</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Total debit') }}:</span> {{ detail.balance.total_debit }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Total credit') }}:</span> {{ detail.balance.total_credit }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Balance') }}:</span> <span class="font-semibold">{{ detail.balance.balance }}</span></div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Next due') }}:</span> {{ formatDate(detail.account.next_due_date) }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Enrollment') }}:</span> {{ t(detail.account.enrollment_status.replaceAll('_', ' ')) }}</div>
              </div>

              <template v-if="canManage && detail.account.account_status === 'OPEN'">
                <h3 class="m-0">{{ t('Add charge') }}</h3>
                <form class="grid formgrid" novalidate @submit.prevent="addCharge">
                  <div class="field col-12 md:col-3">
                    <label for="fc-head" class="text-sm">{{ t('Fee head *') }}</label>
                    <Select v-model="chargeHeadId" input-id="fc-head" :options="headOptions" option-label="label" option-value="value" :placeholder="t('Select fee head')" />
                  </div>
                  <div class="field col-12 md:col-2">
                    <label for="fc-type" class="text-sm">{{ t('Charge type') }}</label>
                    <Select v-model="chargeType" input-id="fc-type" :options="chargeTypeOptions" option-label="label" option-value="value" />
                  </div>
                  <div class="field col-12 md:col-2">
                    <label for="fc-year" class="text-sm">{{ t('Course year') }}</label>
                    <Select v-model="chargeYear" input-id="fc-year" :options="yearOptions" option-label="label" option-value="value" />
                  </div>
                  <div class="field col-12 md:col-2">
                    <label for="fc-amount" class="text-sm">{{ t('Amount *') }}</label>
                    <InputText id="fc-amount" v-model="chargeAmount" type="number" min="0" step="0.01" fluid />
                  </div>
                  <div class="field col-12 md:col-3">
                    <label for="fc-desc" class="text-sm">{{ t('Description *') }}</label>
                    <InputText id="fc-desc" v-model="chargeDescription" maxlength="255" fluid />
                  </div>
                  <div class="col-12 flex flex-wrap gap-2">
                    <Button type="submit" :label="working ? t('Saving…') : t('Add charge')" :disabled="working" />
                    <Button type="button" severity="secondary" :label="t('Post Year 2 charges')" :disabled="working" @click="postYear2" />
                  </div>
                </form>

                <h3 class="m-0">{{ t('Next due date') }}</h3>
                <form class="grid formgrid" novalidate @submit.prevent="saveDueDate">
                  <div class="field col-12 md:col-4">
                    <label for="fd-date" class="text-sm">{{ t('Next due date') }}</label>
                    <InputText id="fd-date" v-model="dueDate" type="date" fluid />
                  </div>
                  <div class="field col-12 md:col-6">
                    <label for="fd-reason" class="text-sm">{{ t('Reason *') }}</label>
                    <InputText id="fd-reason" v-model="dueReason" maxlength="500" fluid />
                  </div>
                  <div class="field col-12 md:col-2 flex align-items-end">
                    <Button type="submit" :label="t('Update due date')" :disabled="working" />
                  </div>
                </form>
              </template>

              <template v-if="canApprove && detail.account.enrollment_status !== 'PROVISIONAL'">
                <h3 class="m-0">{{ t('Settle and refund') }}</h3>
                <p class="m-0 text-sm">{{ t('Left before training started: everything paid is returned. After that: only refundable fee heads (caution money), less unpaid dues.') }}</p>
                <FormAlert :error="settlementError" />
                <div v-if="!settlement"><Button severity="secondary" :label="t('Check refund')" :disabled="working" @click="loadSettlement" /></div>
                <p v-else-if="settlement.blocked_code" class="m-0" role="status">{{ t(CODE_MESSAGES[settlement.blocked_code]!) }}</p>
                <template v-else>
                  <p class="m-0">{{ settlement.rule === 'FULL' ? t('Left on {left}, before training started on {start}: full refund.', { left: formatDate(settlement.ended_on), start: formatDate(settlement.training_start_date) }) : settlement.rule === 'NOT_REFUNDABLE' ? t('This state returns the caution money of government ITIs only after completion of the training; only money above the dues is returned.') : t('Training had started: only refundable fee heads are returned.') }}</p>
                  <DataTable v-if="settlement.lines.length > 0" :value="settlement.lines">
                    <Column :header="t('Head')"><template #body="{ data }">{{ data.head_code }} — {{ data.head_name }}</template></Column>
                    <Column :header="t('Year')"><template #body="{ data }">{{ data.course_year }}</template></Column>
                    <Column :header="t('Charge cancelled')"><template #body="{ data }">{{ data.credit_amount }}</template></Column>
                  </DataTable>
                  <div class="flex flex-wrap gap-4">
                    <span>{{ t('Balance before') }}: {{ settlement.balance }}</span>
                    <span>{{ t('To refund') }}: <span class="font-semibold">{{ settlement.refund_amount }}</span></span>
                    <span>{{ t('Still due') }}: <span class="font-semibold">{{ settlement.due_amount }}</span></span>
                  </div>
                  <form class="flex flex-wrap align-items-end gap-2" novalidate @submit.prevent="settle">
                    <div v-if="Number(settlement.refund_amount) > 0" class="field m-0">
                      <label for="fs-method" class="text-sm">{{ t('Refund method') }}</label>
                      <Select v-model="refundMethod" input-id="fs-method" :options="refundMethodOptions" option-label="label" option-value="value" />
                    </div>
                    <Button type="submit" :label="working ? t('Saving…') : Number(settlement.refund_amount) > 0 ? t('Settle and approve refund') : t('Settle account')" :disabled="working" />
                    <Button type="button" severity="secondary" :label="t('Cancel')" @click="settlement = null" />
                  </form>
                </template>
              </template>

              <h3 class="m-0">{{ t('Charges') }}</h3>
              <p v-if="detail.charges.length === 0" class="m-0">{{ t('No charges yet.') }}</p>
              <DataTable v-else :value="detail.charges">
                <Column :header="t('Head')"><template #body="{ data }">{{ data.head_code }} — {{ data.head_name }}</template></Column>
                <Column :header="t('Year')"><template #body="{ data }">{{ data.course_year }}</template></Column>
                <Column :header="t('Description')"><template #body="{ data }">{{ data.description }}</template></Column>
                <Column :header="t('Amount')"><template #body="{ data }">{{ data.amount }}</template></Column>
                <Column :header="t('Outstanding')"><template #body="{ data }">{{ data.outstanding_amount }}</template></Column>
              </DataTable>

              <h3 class="m-0">{{ t('Ledger') }}</h3>
              <p v-if="detail.ledger.length === 0" class="m-0">{{ t('No ledger entries yet.') }}</p>
              <DataTable v-else :value="detail.ledger">
                <Column :header="t('Date')"><template #body="{ data }">{{ formatDate(data.posted_at) }}</template></Column>
                <Column :header="t('Type')"><template #body="{ data }">{{ data.entry_type }}</template></Column>
                <Column :header="t('Narration')"><template #body="{ data }">{{ data.narration }}</template></Column>
                <Column :header="t('Debit')"><template #body="{ data }">{{ data.debit_amount }}</template></Column>
                <Column :header="t('Credit')"><template #body="{ data }">{{ data.credit_amount }}</template></Column>
              </DataTable>
            </template>
          </div>
        </template>
      </Card>
    </template>
  </section>
</template>
