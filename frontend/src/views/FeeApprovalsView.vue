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
import Tab from 'primevue/tab';
import TabList from 'primevue/tablist';
import TabPanel from 'primevue/tabpanel';
import TabPanels from 'primevue/tabpanels';
import Tabs from 'primevue/tabs';
import Tag from 'primevue/tag';
import { api } from '../api';
import type { FeeAccount, FeeAdjustment, FeeCharge, FeePayment, FeePaymentReversal, FeeRefund, FeeWaiver } from '../api/types';
import { mergeById, searchWhileTyping } from '../api/picker';
import FormAlert from '../components/FormAlert.vue';
import { useAuthStore } from '../stores/auth';
import { formatDate } from '../format';

const auth = useAuthStore();

const instituteId = computed(() => auth.activeInstituteId);
const canView = computed(() => instituteId.value !== null && auth.canInInstitute('fees.view', instituteId.value));
const canManage = computed(() => instituteId.value !== null && auth.canInInstitute('fees.manage', instituteId.value));
const canApprove = computed(() => instituteId.value !== null && auth.canInInstitute('fees.approve', instituteId.value));

type Decision = { status: string; requested_by: number; decided_by: number | null };
/** The API refuses approval by the person who made the request. */
const isOwnPending = (row: Decision) => row.status === 'PENDING' && canApprove.value && row.requested_by === auth.user?.id;
/** …and a payout by someone who both requested and approved it (a settlement). */
const decidedAlone = (row: Decision) => row.requested_by === auth.user?.id && row.decided_by === auth.user?.id;

const activeTab = ref('waivers');
const loading = ref(false);
const error = ref<unknown>(null);
const success = ref('');
const working = ref(false);

const accounts = ref<FeeAccount[]>([]);
const toOption = (a: FeeAccount) => ({ value: String(a.id), label: `${a.student_name} (${a.student_code}) — ${a.batch_code} — ${a.balance}` });
const accountOptions = computed(() => accounts.value.filter((a) => a.account_status === 'OPEN').map(toOption));
// Extra money can also be refunded after the account is closed.
const refundAccountOptions = computed(() => accounts.value.filter((a) => a.account_status === 'OPEN' || Number(a.balance) < 0).map(toOption));
const searchAccounts = searchWhileTyping(async (q) => {
  if (!auth.activeOrgId || instituteId.value === null) return;
  accounts.value = mergeById(accounts.value, (await api.listFeeAccounts(auth.activeOrgId, instituteId.value, { q })).feeAccounts);
});
const searchPayments = searchWhileTyping(async (q) => {
  if (!auth.activeOrgId || instituteId.value === null) return;
  payments.value = mergeById(payments.value, (await api.listFeePayments(auth.activeOrgId, instituteId.value, { status: 'POSTED', q })).payments);
});

// —— Waivers ——
const waivers = ref<FeeWaiver[]>([]);
const waiverFilter = ref('');
const waiverError = ref<unknown>(null);
const showWaiver = ref(false);
const waiverAccountId = ref('');
const waiverType = ref('CONCESSION');
const waiverScheme = ref('');
const waiverAmount = ref('');
const waiverReason = ref('');
const waiverDecision = ref('');
const waiverTypeOptions = ['CONCESSION', 'SCHOLARSHIP', 'HARDSHIP', 'OTHER'].map((value) => ({ value, label: t(value) }));

// —— Adjustments ——
const adjustments = ref<FeeAdjustment[]>([]);
const charges = ref<FeeCharge[]>([]);
const adjustmentFilter = ref('');
const adjustmentError = ref<unknown>(null);
const showAdjustment = ref(false);
const adjAccountId = ref('');
const adjChargeId = ref('');
const adjType = ref('CREDIT');
const adjAmount = ref('');
const adjReason = ref('');
const adjDecision = ref('');
const adjTypeOptions = [
  { value: 'CREDIT', label: t('Credit') },
  { value: 'DEBIT', label: t('Debit') },
];
const chargeOptions = computed(() =>
  charges.value.map((c) => ({ value: String(c.id), label: `${c.head_code} Y${c.course_year} — ${c.description} (${c.outstanding_amount})` })),
);

// —— Refunds ——
const refunds = ref<FeeRefund[]>([]);
const refundFilter = ref('');
const refundError = ref<unknown>(null);
const showRefund = ref(false);
const refundAccountId = ref('');
const refundAmount = ref('');
const refundMethod = ref('CASH');
const refundReference = ref('');
const refundReason = ref('');
const refundDecision = ref('');
const payReference = ref('');
const refundMethodOptions = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'].map((value) => ({ value, label: t(value.replaceAll('_', ' ')) }));

// —— Reversals ——
const reversals = ref<FeePaymentReversal[]>([]);
const payments = ref<FeePayment[]>([]);
const reversalFilter = ref('');
const reversalError = ref<unknown>(null);
const showReversal = ref(false);
const reversalPaymentId = ref('');
const reversalReason = ref('');
const reversalDecision = ref('');
const paymentOptions = computed(() =>
  payments.value.map((p) => ({ value: String(p.id), label: `${p.payment_number} — ${p.amount} — ${p.payment_method} — ${p.student_name ?? ''}` })),
);

const statusFilterOptions = computed(() => {
  const base = activeTab.value === 'reversals'
    ? ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXECUTED']
    : activeTab.value === 'adjustments'
      ? ['PENDING', 'APPROVED', 'REJECTED']
      : ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'PAID'];
  return [{ value: '', label: t('All statuses') }, ...base.map((s) => ({ value: s, label: t(s) }))];
});

function statusSeverity(status: string): 'success' | 'info' | 'warn' | 'danger' | 'secondary' {
  if (status === 'APPROVED' || status === 'PAID' || status === 'EXECUTED') return 'success';
  if (status === 'REJECTED' || status === 'CANCELLED') return 'danger';
  if (status === 'PENDING') return 'warn';
  return 'info';
}

function currentFilter(): string {
  if (activeTab.value === 'waivers') return waiverFilter.value;
  if (activeTab.value === 'adjustments') return adjustmentFilter.value;
  if (activeTab.value === 'refunds') return refundFilter.value;
  return reversalFilter.value;
}

async function loadAccounts(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  try {
    const result = await api.listFeeAccounts(auth.activeOrgId, instituteId.value);
    accounts.value = result.feeAccounts;
  } catch {
    accounts.value = [];
  }
}

async function load(): Promise<void> {
  error.value = null;
  if (!auth.activeOrgId || !canView.value || instituteId.value === null) {
    waivers.value = [];
    adjustments.value = [];
    refunds.value = [];
    reversals.value = [];
    return;
  }
  loading.value = true;
  try {
    const orgId = auth.activeOrgId;
    const instId = instituteId.value;
    const status = currentFilter() || undefined;
    if (activeTab.value === 'waivers') {
      waivers.value = (await api.listFeeWaivers(orgId, instId, { status })).feeWaivers;
    } else if (activeTab.value === 'adjustments') {
      adjustments.value = (await api.listFeeAdjustments(orgId, instId, { status })).feeAdjustments;
    } else if (activeTab.value === 'refunds') {
      refunds.value = (await api.listFeeRefunds(orgId, instId, { status })).feeRefunds;
    } else {
      reversals.value = (await api.listFeeReversals(orgId, instId, { status })).feePaymentReversals;
    }
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

async function switchTab(): Promise<void> {
  success.value = '';
  waiverFilter.value = '';
  adjustmentFilter.value = '';
  refundFilter.value = '';
  reversalFilter.value = '';
  waiverDecision.value = '';
  adjDecision.value = '';
  refundDecision.value = '';
  reversalDecision.value = '';
  await load();
}

async function reload(): Promise<void> {
  await Promise.all([load(), loadAccounts()]);
}

async function toggleWaiverForm(): Promise<void> {
  showWaiver.value = !showWaiver.value;
  waiverError.value = null;
  if (!showWaiver.value) return;
  waiverAccountId.value = '';
  waiverType.value = 'CONCESSION';
  waiverScheme.value = '';
  waiverAmount.value = '';
  waiverReason.value = '';
  await loadAccounts();
}

async function saveWaiver(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  waiverError.value = null;
  if (!waiverAccountId.value || !waiverAmount.value.trim() || !waiverReason.value.trim()) {
    waiverError.value = new Error(t('Choose a fee account and enter amount and reason.'));
    return;
  }
  working.value = true;
  try {
    await api.createFeeWaiver(auth.activeOrgId, instituteId.value, {
      student_fee_account_id: Number(waiverAccountId.value),
      waiver_type: waiverType.value,
      scheme_name: waiverScheme.value.trim() || null,
      amount: Number(waiverAmount.value),
      reason: waiverReason.value.trim(),
    });
    success.value = t('Waiver request created.');
    showWaiver.value = false;
    await reload();
  } catch (err) {
    waiverError.value = err;
  } finally {
    working.value = false;
  }
}

async function decideWaiver(waiver: FeeWaiver, action: 'approve' | 'reject' | 'cancel'): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  waiverError.value = null;
  const note = waiverDecision.value.trim();
  if (action === 'reject' && !note) {
    waiverError.value = new Error(t('Enter the decision reason.'));
    return;
  }
  working.value = true;
  try {
    if (action === 'approve') await api.approveFeeWaiver(auth.activeOrgId, instituteId.value, waiver.id, { decision_reason: note || undefined });
    else if (action === 'reject') await api.rejectFeeWaiver(auth.activeOrgId, instituteId.value, waiver.id, { decision_reason: note });
    else await api.cancelFeeWaiver(auth.activeOrgId, instituteId.value, waiver.id, { reason: note || undefined });
    success.value = t('Waiver updated.');
    waiverDecision.value = '';
    await load();
  } catch (err) {
    waiverError.value = err;
  } finally {
    working.value = false;
  }
}

async function toggleAdjustmentForm(): Promise<void> {
  showAdjustment.value = !showAdjustment.value;
  adjustmentError.value = null;
  if (!showAdjustment.value) return;
  adjAccountId.value = '';
  adjChargeId.value = '';
  adjType.value = 'CREDIT';
  adjAmount.value = '';
  adjReason.value = '';
  charges.value = [];
  await loadAccounts();
}

async function loadCharges(): Promise<void> {
  charges.value = [];
  adjChargeId.value = '';
  if (!auth.activeOrgId || instituteId.value === null || !adjAccountId.value) return;
  try {
    const result = await api.getFeeAccount(auth.activeOrgId, instituteId.value, Number(adjAccountId.value));
    charges.value = result.charges;
  } catch (err) {
    adjustmentError.value = err;
  }
}

async function saveAdjustment(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  adjustmentError.value = null;
  if (!adjChargeId.value || !adjAmount.value.trim() || !adjReason.value.trim()) {
    adjustmentError.value = new Error(t('Choose a charge and enter amount and reason.'));
    return;
  }
  working.value = true;
  try {
    await api.createFeeAdjustment(auth.activeOrgId, instituteId.value, {
      student_fee_charge_id: Number(adjChargeId.value),
      adjustment_type: adjType.value as 'DEBIT' | 'CREDIT',
      amount: Number(adjAmount.value),
      reason: adjReason.value.trim(),
    });
    success.value = t('Adjustment request created.');
    showAdjustment.value = false;
    await reload();
  } catch (err) {
    adjustmentError.value = err;
  } finally {
    working.value = false;
  }
}

async function decideAdjustment(adjustment: FeeAdjustment, action: 'approve' | 'reject'): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  adjustmentError.value = null;
  const note = adjDecision.value.trim();
  if (action === 'reject' && !note) {
    adjustmentError.value = new Error(t('Enter the decision reason.'));
    return;
  }
  working.value = true;
  try {
    if (action === 'approve') await api.approveFeeAdjustment(auth.activeOrgId, instituteId.value, adjustment.id, { decision_reason: note || undefined });
    else await api.rejectFeeAdjustment(auth.activeOrgId, instituteId.value, adjustment.id, { decision_reason: note });
    success.value = t('Adjustment updated.');
    adjDecision.value = '';
    await load();
  } catch (err) {
    adjustmentError.value = err;
  } finally {
    working.value = false;
  }
}

async function toggleRefundForm(): Promise<void> {
  showRefund.value = !showRefund.value;
  refundError.value = null;
  if (!showRefund.value) return;
  refundAccountId.value = '';
  refundAmount.value = '';
  refundMethod.value = 'CASH';
  refundReference.value = '';
  refundReason.value = '';
  payReference.value = '';
  await loadAccounts();
}

async function saveRefund(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  refundError.value = null;
  if (!refundAccountId.value || !refundAmount.value.trim() || !refundReason.value.trim()) {
    refundError.value = new Error(t('Choose a fee account and enter amount and reason.'));
    return;
  }
  working.value = true;
  try {
    await api.createFeeRefund(auth.activeOrgId, instituteId.value, {
      student_fee_account_id: Number(refundAccountId.value),
      amount: Number(refundAmount.value),
      refund_method: refundMethod.value,
      reference_number: refundReference.value.trim() || null,
      reason: refundReason.value.trim(),
    });
    success.value = t('Refund request created.');
    showRefund.value = false;
    await reload();
  } catch (err) {
    refundError.value = err;
  } finally {
    working.value = false;
  }
}

async function decideRefund(refund: FeeRefund, action: 'approve' | 'reject' | 'cancel' | 'pay'): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  refundError.value = null;
  const note = refundDecision.value.trim();
  if (action === 'reject' && !note) {
    refundError.value = new Error(t('Enter the decision reason.'));
    return;
  }
  working.value = true;
  try {
    if (action === 'approve') await api.approveFeeRefund(auth.activeOrgId, instituteId.value, refund.id, { decision_reason: note || undefined });
    else if (action === 'reject') await api.rejectFeeRefund(auth.activeOrgId, instituteId.value, refund.id, { decision_reason: note });
    else if (action === 'cancel') await api.cancelFeeRefund(auth.activeOrgId, instituteId.value, refund.id, { reason: note || undefined });
    else await api.payFeeRefund(auth.activeOrgId, instituteId.value, refund.id, { reference_number: payReference.value.trim() || undefined });
    success.value = t('Refund updated.');
    refundDecision.value = '';
    await load();
  } catch (err) {
    refundError.value = err;
  } finally {
    working.value = false;
  }
}

async function toggleReversalForm(): Promise<void> {
  showReversal.value = !showReversal.value;
  reversalError.value = null;
  if (!showReversal.value) return;
  reversalPaymentId.value = '';
  reversalReason.value = '';
  payments.value = [];
  if (!auth.activeOrgId || instituteId.value === null) return;
  try {
    const result = await api.listFeePayments(auth.activeOrgId, instituteId.value, { status: 'POSTED' });
    payments.value = result.payments;
  } catch (err) {
    reversalError.value = err;
  }
}

async function saveReversal(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  reversalError.value = null;
  if (!reversalPaymentId.value || !reversalReason.value.trim()) {
    reversalError.value = new Error(t('Choose a payment and enter a reason.'));
    return;
  }
  working.value = true;
  try {
    await api.createFeeReversal(auth.activeOrgId, instituteId.value, {
      original_payment_id: Number(reversalPaymentId.value),
      reason: reversalReason.value.trim(),
    });
    success.value = t('Payment reversal request created.');
    showReversal.value = false;
    await reload();
  } catch (err) {
    reversalError.value = err;
  } finally {
    working.value = false;
  }
}

async function decideReversal(reversal: FeePaymentReversal, action: 'approve' | 'reject' | 'cancel' | 'execute'): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  reversalError.value = null;
  const note = reversalDecision.value.trim();
  if (action === 'reject' && !note) {
    reversalError.value = new Error(t('Enter the decision reason.'));
    return;
  }
  working.value = true;
  try {
    if (action === 'approve') await api.approveFeeReversal(auth.activeOrgId, instituteId.value, reversal.id, { decision_reason: note || undefined });
    else if (action === 'reject') await api.rejectFeeReversal(auth.activeOrgId, instituteId.value, reversal.id, { decision_reason: note });
    else if (action === 'cancel') await api.cancelFeeReversal(auth.activeOrgId, instituteId.value, reversal.id, { reason: note || undefined });
    else await api.executeFeeReversal(auth.activeOrgId, instituteId.value, reversal.id);
    success.value = t('Payment reversal updated.');
    reversalDecision.value = '';
    await load();
  } catch (err) {
    reversalError.value = err;
  } finally {
    working.value = false;
  }
}

onMounted(() => {
  void load();
});

watch(activeTab, () => {
  void switchTab();
});

watch(
  () => [auth.activeOrgId, auth.activeInstituteId],
  () => {
    success.value = '';
    showWaiver.value = false;
    showAdjustment.value = false;
    showRefund.value = false;
    showReversal.value = false;
    waiverFilter.value = '';
    adjustmentFilter.value = '';
    refundFilter.value = '';
    reversalFilter.value = '';
    void load();
  },
);
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('Fee approvals') }}</h1>
        <p class="m-0 mt-1">{{ auth.activeInstitute?.official_name ?? t('No institute selected') }}</p>
      </div>
    </div>

    <Card v-if="instituteId === null">
      <template #content>
        <p class="m-0">{{ t('Select an institute in the header to manage fee approvals.') }}</p>
      </template>
    </Card>

    <Card v-else-if="!canView">
      <template #content>
        <p class="m-0">{{ t('You do not have permission to view fee approvals for this institute.') }}</p>
      </template>
    </Card>

    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
      <FormAlert :error="error" />

      <Tabs v-model:value="activeTab">
        <TabList>
          <Tab value="waivers">{{ t('Waivers') }}</Tab>
          <Tab value="adjustments">{{ t('Adjustments') }}</Tab>
          <Tab value="refunds">{{ t('Refunds') }}</Tab>
          <Tab value="reversals">{{ t('Payment reversals') }}</Tab>
        </TabList>
        <TabPanels>
          <TabPanel value="waivers">
            <div class="flex flex-column gap-3">
              <div class="flex flex-wrap align-items-end gap-2">
                <div class="field m-0">
                  <label for="wv-filter" class="text-sm">{{ t('Status') }}</label>
                  <Select v-model="waiverFilter" input-id="wv-filter" :options="statusFilterOptions" :placeholder="statusFilterOptions[0]?.label" option-label="label" option-value="value" @update:model-value="load" />
                </div>
                <Button v-if="canManage" :label="showWaiver ? t('Close form') : t('Request waiver')" @click="toggleWaiverForm" />
                <div v-if="canApprove" class="field m-0">
                  <label for="wv-decision" class="text-sm">{{ t('Decision reason') }}</label>
                  <InputText id="wv-decision" v-model="waiverDecision" maxlength="1000" :placeholder="t('Required to reject')" />
                </div>
              </div>
              <FormAlert :error="waiverError" />
              <Card v-if="showWaiver && canManage">
                <template #title>{{ t('Request waiver') }}</template>
                <template #content>
                  <form class="grid formgrid" novalidate @submit.prevent="saveWaiver">
                    <div class="field col-12 md:col-4">
                      <label for="wv-account">{{ t('Fee account *') }}</label>
                      <Select v-model="waiverAccountId" input-id="wv-account" filter @filter="searchAccounts" :options="accountOptions" option-label="label" option-value="value" :placeholder="t('Select fee account')" />
                    </div>
                    <div class="field col-12 md:col-2">
                      <label for="wv-type">{{ t('Waiver type') }}</label>
                      <Select v-model="waiverType" input-id="wv-type" :options="waiverTypeOptions" option-label="label" option-value="value" />
                    </div>
                    <div class="field col-12 md:col-2">
                      <label for="wv-amount">{{ t('Amount *') }}</label>
                      <InputText id="wv-amount" v-model="waiverAmount" type="number" min="0" step="0.01" fluid />
                    </div>
                    <div class="field col-12 md:col-4">
                      <label for="wv-scheme">{{ t('Scheme name') }}</label>
                      <InputText id="wv-scheme" v-model="waiverScheme" maxlength="150" fluid />
                    </div>
                    <div class="field col-12">
                      <label for="wv-reason">{{ t('Reason *') }}</label>
                      <InputText id="wv-reason" v-model="waiverReason" maxlength="2000" fluid />
                    </div>
                    <div class="col-12 flex flex-wrap gap-2">
                      <Button type="submit" :label="working ? t('Saving…') : t('Submit request')" :disabled="working" />
                      <Button type="button" severity="secondary" :label="t('Cancel')" @click="showWaiver = false" />
                    </div>
                  </form>
                </template>
              </Card>
              <p v-if="loading && waivers.length === 0" class="m-0">{{ t('Loading…') }}</p>
              <p v-else-if="waivers.length === 0" class="m-0">{{ t('No waiver requests found.') }}</p>
              <DataTable v-else :value="waivers" paginator :rows="15" :always-show-paginator="false">
                <Column :header="t('Number')"><template #body="{ data }"><code>{{ data.waiver_number }}</code></template></Column>
                <Column :header="t('Student')"><template #body="{ data }">{{ data.student_name }} ({{ data.student_code }})</template></Column>
                <Column :header="t('Type')"><template #body="{ data }">{{ t(data.waiver_type) }}</template></Column>
                <Column :header="t('Amount')"><template #body="{ data }">{{ data.amount }}</template></Column>
                <Column :header="t('Reason')"><template #body="{ data }">{{ data.reason }}</template></Column>
                <Column :header="t('Status')"><template #body="{ data }"><Tag :value="t(data.status)" :severity="statusSeverity(data.status)" /></template></Column>
                <Column :header="t('Actions')">
                  <template #body="{ data }">
                    <div class="flex flex-wrap gap-1">
                      <span v-if="isOwnPending(data)" class="text-sm">{{ t('Waiting for another person to approve') }}</span>
                      <template v-else-if="data.status === 'PENDING' && canApprove">
                        <Button size="small" :label="t('Approve')" :disabled="working" @click="decideWaiver(data, 'approve')" />
                        <Button size="small" severity="danger" :label="t('Reject')" :disabled="working" @click="decideWaiver(data, 'reject')" />
                      </template>
                      <Button v-if="data.status === 'PENDING' && canManage" size="small" severity="secondary" :label="t('Cancel')" :disabled="working" @click="decideWaiver(data, 'cancel')" />
                    </div>
                  </template>
                </Column>
              </DataTable>
            </div>
          </TabPanel>

          <TabPanel value="adjustments">
            <div class="flex flex-column gap-3">
              <div class="flex flex-wrap align-items-end gap-2">
                <div class="field m-0">
                  <label for="adj-filter" class="text-sm">{{ t('Status') }}</label>
                  <Select v-model="adjustmentFilter" input-id="adj-filter" :options="statusFilterOptions" :placeholder="statusFilterOptions[0]?.label" option-label="label" option-value="value" @update:model-value="load" />
                </div>
                <Button v-if="canManage" :label="showAdjustment ? t('Close form') : t('Request adjustment')" @click="toggleAdjustmentForm" />
                <div v-if="canApprove" class="field m-0">
                  <label for="adj-decision" class="text-sm">{{ t('Decision reason') }}</label>
                  <InputText id="adj-decision" v-model="adjDecision" maxlength="1000" :placeholder="t('Required to reject')" />
                </div>
              </div>
              <FormAlert :error="adjustmentError" />
              <Card v-if="showAdjustment && canManage">
                <template #title>{{ t('Request adjustment') }}</template>
                <template #content>
                  <form class="grid formgrid" novalidate @submit.prevent="saveAdjustment">
                    <div class="field col-12 md:col-4">
                      <label for="adj-account">{{ t('Fee account *') }}</label>
                      <Select v-model="adjAccountId" input-id="adj-account" filter @filter="searchAccounts" :options="accountOptions" option-label="label" option-value="value" :placeholder="t('Select fee account')" @update:model-value="loadCharges" />
                    </div>
                    <div class="field col-12 md:col-4">
                      <label for="adj-charge">{{ t('Charge *') }}</label>
                      <Select v-model="adjChargeId" input-id="adj-charge" :options="chargeOptions" option-label="label" option-value="value" :disabled="!adjAccountId" :placeholder="t('Select charge')" />
                    </div>
                    <div class="field col-12 md:col-2">
                      <label for="adj-type">{{ t('Type') }}</label>
                      <Select v-model="adjType" input-id="adj-type" :options="adjTypeOptions" option-label="label" option-value="value" />
                    </div>
                    <div class="field col-12 md:col-2">
                      <label for="adj-amount">{{ t('Amount *') }}</label>
                      <InputText id="adj-amount" v-model="adjAmount" type="number" min="0" step="0.01" fluid />
                    </div>
                    <div class="field col-12">
                      <label for="adj-reason">{{ t('Reason *') }}</label>
                      <InputText id="adj-reason" v-model="adjReason" maxlength="2000" fluid />
                    </div>
                    <div class="col-12 flex flex-wrap gap-2">
                      <Button type="submit" :label="working ? t('Saving…') : t('Submit request')" :disabled="working" />
                      <Button type="button" severity="secondary" :label="t('Cancel')" @click="showAdjustment = false" />
                    </div>
                  </form>
                </template>
              </Card>
              <p v-if="loading && adjustments.length === 0" class="m-0">{{ t('Loading…') }}</p>
              <p v-else-if="adjustments.length === 0" class="m-0">{{ t('No adjustment requests found.') }}</p>
              <DataTable v-else :value="adjustments" paginator :rows="15" :always-show-paginator="false">
                <Column :header="t('Number')"><template #body="{ data }"><code>{{ data.adjustment_number }}</code></template></Column>
                <Column :header="t('Charge')"><template #body="{ data }">{{ data.head_code }} — {{ data.charge_description }}</template></Column>
                <Column :header="t('Type')"><template #body="{ data }">{{ t(data.adjustment_type) }}</template></Column>
                <Column :header="t('Amount')"><template #body="{ data }">{{ data.amount }}</template></Column>
                <Column :header="t('Reason')"><template #body="{ data }">{{ data.reason }}</template></Column>
                <Column :header="t('Status')"><template #body="{ data }"><Tag :value="t(data.status)" :severity="statusSeverity(data.status)" /></template></Column>
                <Column :header="t('Actions')">
                  <template #body="{ data }">
                    <span v-if="isOwnPending(data)" class="text-sm">{{ t('Waiting for another person to approve') }}</span>
                    <div v-else-if="data.status === 'PENDING' && canApprove" class="flex flex-wrap gap-1">
                      <Button size="small" :label="t('Approve')" :disabled="working" @click="decideAdjustment(data, 'approve')" />
                      <Button size="small" severity="danger" :label="t('Reject')" :disabled="working" @click="decideAdjustment(data, 'reject')" />
                    </div>
                  </template>
                </Column>
              </DataTable>
            </div>
          </TabPanel>

          <TabPanel value="refunds">
            <div class="flex flex-column gap-3">
              <div class="flex flex-wrap align-items-end gap-2">
                <div class="field m-0">
                  <label for="rf-filter" class="text-sm">{{ t('Status') }}</label>
                  <Select v-model="refundFilter" input-id="rf-filter" :options="statusFilterOptions" :placeholder="statusFilterOptions[0]?.label" option-label="label" option-value="value" @update:model-value="load" />
                </div>
                <Button v-if="canManage" :label="showRefund ? t('Close form') : t('Request refund')" @click="toggleRefundForm" />
                <div v-if="canApprove" class="field m-0">
                  <label for="rf-decision" class="text-sm">{{ t('Decision reason') }}</label>
                  <InputText id="rf-decision" v-model="refundDecision" maxlength="1000" :placeholder="t('Required to reject')" />
                </div>
                <div class="field m-0">
                  <label for="rf-pay-ref" class="text-sm">{{ t('Payment reference') }}</label>
                  <InputText id="rf-pay-ref" v-model="payReference" maxlength="100" />
                </div>
              </div>
              <FormAlert :error="refundError" />
              <Card v-if="showRefund && canManage">
                <template #title>{{ t('Request refund') }}</template>
                <template #content>
                  <form class="grid formgrid" novalidate @submit.prevent="saveRefund">
                    <div class="field col-12 md:col-4">
                      <label for="rf-account">{{ t('Fee account *') }}</label>
                      <Select v-model="refundAccountId" input-id="rf-account" filter :options="refundAccountOptions" @filter="searchAccounts" option-label="label" option-value="value" :placeholder="t('Select fee account')" />
                    </div>
                    <div class="field col-12 md:col-2">
                      <label for="rf-amount">{{ t('Amount *') }}</label>
                      <InputText id="rf-amount" v-model="refundAmount" type="number" min="0" step="0.01" fluid />
                    </div>
                    <div class="field col-12 md:col-3">
                      <label for="rf-method">{{ t('Refund method') }}</label>
                      <Select v-model="refundMethod" input-id="rf-method" :options="refundMethodOptions" option-label="label" option-value="value" />
                    </div>
                    <div class="field col-12 md:col-3">
                      <label for="rf-ref">{{ t('Reference number') }}</label>
                      <InputText id="rf-ref" v-model="refundReference" maxlength="100" fluid />
                    </div>
                    <div class="field col-12">
                      <label for="rf-reason">{{ t('Reason *') }}</label>
                      <InputText id="rf-reason" v-model="refundReason" maxlength="2000" fluid />
                    </div>
                    <div class="col-12 flex flex-wrap gap-2">
                      <Button type="submit" :label="working ? t('Saving…') : t('Submit request')" :disabled="working" />
                      <Button type="button" severity="secondary" :label="t('Cancel')" @click="showRefund = false" />
                    </div>
                  </form>
                </template>
              </Card>
              <p v-if="loading && refunds.length === 0" class="m-0">{{ t('Loading…') }}</p>
              <p v-else-if="refunds.length === 0" class="m-0">{{ t('No refund requests found.') }}</p>
              <DataTable v-else :value="refunds" paginator :rows="15" :always-show-paginator="false">
                <Column :header="t('Number')"><template #body="{ data }"><code>{{ data.refund_number }}</code></template></Column>
                <Column :header="t('Student')"><template #body="{ data }">{{ data.student_name ?? '—' }} ({{ data.student_code ?? '—' }})</template></Column>
                <Column :header="t('Amount')"><template #body="{ data }">{{ data.amount }}</template></Column>
                <Column :header="t('Method')"><template #body="{ data }">{{ t(data.refund_method.replaceAll('_', ' ')) }}</template></Column>
                <Column :header="t('Status')"><template #body="{ data }"><Tag :value="t(data.status)" :severity="statusSeverity(data.status)" /></template></Column>
                <Column :header="t('Actions')">
                  <template #body="{ data }">
                    <div class="flex flex-wrap gap-1">
                      <span v-if="isOwnPending(data)" class="text-sm">{{ t('Waiting for another person to approve') }}</span>
                      <template v-else-if="data.status === 'PENDING' && canApprove">
                        <Button size="small" :label="t('Approve')" :disabled="working" @click="decideRefund(data, 'approve')" />
                        <Button size="small" severity="danger" :label="t('Reject')" :disabled="working" @click="decideRefund(data, 'reject')" />
                      </template>
                      <Button v-if="data.status === 'APPROVED' && canManage && !decidedAlone(data)" size="small" :label="t('Mark paid')" :disabled="working" @click="decideRefund(data, 'pay')" />
                      <Button v-if="['PENDING', 'APPROVED'].includes(data.status) && canManage" size="small" severity="secondary" :label="t('Cancel')" :disabled="working" @click="decideRefund(data, 'cancel')" />
                    </div>
                  </template>
                </Column>
              </DataTable>
            </div>
          </TabPanel>

          <TabPanel value="reversals">
            <div class="flex flex-column gap-3">
              <div class="flex flex-wrap align-items-end gap-2">
                <div class="field m-0">
                  <label for="rv-filter" class="text-sm">{{ t('Status') }}</label>
                  <Select v-model="reversalFilter" input-id="rv-filter" :options="statusFilterOptions" :placeholder="statusFilterOptions[0]?.label" option-label="label" option-value="value" @update:model-value="load" />
                </div>
                <Button v-if="canManage" :label="showReversal ? t('Close form') : t('Request reversal')" @click="toggleReversalForm" />
                <div v-if="canApprove" class="field m-0">
                  <label for="rv-decision" class="text-sm">{{ t('Decision reason') }}</label>
                  <InputText id="rv-decision" v-model="reversalDecision" maxlength="1000" :placeholder="t('Required to reject')" />
                </div>
              </div>
              <FormAlert :error="reversalError" />
              <Card v-if="showReversal && canManage">
                <template #title>{{ t('Request payment reversal') }}</template>
                <template #content>
                  <form class="grid formgrid" novalidate @submit.prevent="saveReversal">
                    <div class="field col-12 md:col-6">
                      <label for="rv-payment">{{ t('Payment *') }}</label>
                      <Select v-model="reversalPaymentId" input-id="rv-payment" filter @filter="searchPayments" :options="paymentOptions" option-label="label" option-value="value" :placeholder="t('Select payment')" />
                    </div>
                    <div class="field col-12 md:col-6">
                      <label for="rv-reason">{{ t('Reason *') }}</label>
                      <InputText id="rv-reason" v-model="reversalReason" maxlength="2000" fluid />
                    </div>
                    <div class="col-12 flex flex-wrap gap-2">
                      <Button type="submit" :label="working ? t('Saving…') : t('Submit request')" :disabled="working" />
                      <Button type="button" severity="secondary" :label="t('Cancel')" @click="showReversal = false" />
                    </div>
                  </form>
                </template>
              </Card>
              <p v-if="loading && reversals.length === 0" class="m-0">{{ t('Loading…') }}</p>
              <p v-else-if="reversals.length === 0" class="m-0">{{ t('No payment reversals found.') }}</p>
              <DataTable v-else :value="reversals" paginator :rows="15" :always-show-paginator="false">
                <Column :header="t('Number')"><template #body="{ data }"><code>{{ data.reversal_number }}</code></template></Column>
                <Column :header="t('Payment')">
                  <template #body="{ data }">
                    {{ data.payment_number ?? data.original_payment_id }} — {{ data.payment_amount ?? '' }}
                    <div v-if="data.student_name" class="text-sm">{{ data.student_name }} ({{ data.student_code }})</div>
                  </template>
                </Column>
                <Column :header="t('Reason')"><template #body="{ data }">{{ data.reason }}</template></Column>
                <Column :header="t('Status')"><template #body="{ data }"><Tag :value="t(data.status)" :severity="statusSeverity(data.status)" /></template></Column>
                <Column :header="t('Actions')">
                  <template #body="{ data }">
                    <div class="flex flex-wrap gap-1">
                      <span v-if="isOwnPending(data)" class="text-sm">{{ t('Waiting for another person to approve') }}</span>
                      <template v-else-if="data.status === 'PENDING' && canApprove">
                        <Button size="small" :label="t('Approve')" :disabled="working" @click="decideReversal(data, 'approve')" />
                        <Button size="small" severity="danger" :label="t('Reject')" :disabled="working" @click="decideReversal(data, 'reject')" />
                      </template>
                      <Button v-if="data.status === 'APPROVED' && canManage && !decidedAlone(data)" size="small" :label="t('Execute')" :disabled="working" @click="decideReversal(data, 'execute')" />
                      <Button v-if="['PENDING', 'APPROVED'].includes(data.status) && canManage" size="small" severity="secondary" :label="t('Cancel')" :disabled="working" @click="decideReversal(data, 'cancel')" />
                    </div>
                  </template>
                </Column>
              </DataTable>
            </div>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </template>
  </section>
</template>
