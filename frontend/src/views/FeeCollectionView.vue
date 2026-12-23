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
import type { CashDrawer, CashDrawerMovement, FeeAccount, FeePayment, FeeReceipt } from '../api/types';
import { mergeById, searchWhileTyping } from '../api/picker';
import FormAlert from '../components/FormAlert.vue';
import { useAuthStore } from '../stores/auth';
import { formatDate } from '../format';

const auth = useAuthStore();

const instituteId = computed(() => auth.activeInstituteId);
const canView = computed(() => instituteId.value !== null && auth.canInInstitute('fees.view', instituteId.value));
const canCollect = computed(() => instituteId.value !== null && auth.canInInstitute('fees.collect', instituteId.value));

const error = ref<unknown>(null);
const success = ref('');
const paymentSearch = ref('');
const paidId = ref<number | null>(null);
const working = ref(false);

// —— Drawers ——
const currentDrawer = ref<(CashDrawer & { movements: CashDrawerMovement[] }) | null>(null);
const drawers = ref<CashDrawer[]>([]);
const drawerError = ref<unknown>(null);
const openingBalance = ref('0');
const movementType = ref('ADJUSTMENT_IN');
const movementAmount = ref('');
const movementReason = ref('');
const closingBalance = ref('');
const closingNote = ref('');
const movementTypeOptions = ['ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'BANK_DEPOSIT_OUT'].map((value) => ({ value, label: t(value.replaceAll('_', ' ')) }));
const drawerDetail = ref<{ drawer: CashDrawer; movements: CashDrawerMovement[]; summary: Record<string, string | null> } | null>(null);
const drawerDetailError = ref<unknown>(null);
const drawerDetailLoading = ref(false);

// —— Payments ——
const accounts = ref<FeeAccount[]>([]);
const payments = ref<FeePayment[]>([]);
const receipts = ref<FeeReceipt[]>([]);
const paymentsLoading = ref(false);
const paymentError = ref<unknown>(null);
const showPayment = ref(false);
const accountId = ref('');
const amount = ref('');
const method = ref('CASH');
const reference = ref('');
const payerName = ref('');
const paymentDate = ref('');
const idempotencyKey = ref('');
const methodOptions = ['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'CHEQUE', 'DD', 'OTHER'].map((value) => ({ value, label: t(value.replaceAll('_', ' ')) }));
const accountOptions = computed(() =>
  accounts.value.map((a) => ({ value: String(a.id), label: `${a.student_name} (${a.student_code}) — ${a.batch_code} — ${a.balance}` })),
);

/** What is paid over the dues of the account; it stays with the ITI as an advance, so the person confirms it. */
const advance = computed(() => {
  const account = accounts.value.find((a) => String(a.id) === accountId.value);
  return account ? Math.max(0, Math.round((Number(amount.value) - Math.max(0, Number(account.balance))) * 100) / 100) : 0;
});
const advanceAgreed = ref(false);
watch([accountId, amount], () => { advanceAgreed.value = false; });

const selectedPayment = ref<FeePayment | null>(null);
const paymentDetail = ref<{ payment: FeePayment; receipt: FeeReceipt | null; allocations: { head_code: string; head_name: string; allocated_amount: string }[] } | null>(null);
const detailError = ref<unknown>(null);
const detailLoading = ref(false);

function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `pay-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function loadCurrentDrawer(): Promise<void> {
  drawerError.value = null;
  if (!auth.activeOrgId || instituteId.value === null || !canCollect.value) {
    currentDrawer.value = null;
    return;
  }
  try {
    const result = await api.getCurrentDrawer(auth.activeOrgId, instituteId.value);
    currentDrawer.value = result.drawer;
  } catch (err) {
    drawerError.value = err;
  }
}

async function loadDrawers(): Promise<void> {
  drawers.value = [];
  if (!auth.activeOrgId || instituteId.value === null || !canView.value) return;
  try {
    const result = await api.listCashDrawers(auth.activeOrgId, instituteId.value);
    drawers.value = result.cashDrawers;
  } catch (err) {
    drawerError.value = err;
  }
}

async function viewDrawer(drawer: CashDrawer): Promise<void> {
  drawerDetailError.value = null;
  if (!auth.activeOrgId || instituteId.value === null) return;
  drawerDetailLoading.value = true;
  try {
    drawerDetail.value = await api.getCashDrawer(auth.activeOrgId, instituteId.value, drawer.id);
  } catch (err) {
    drawerDetailError.value = err;
  } finally {
    drawerDetailLoading.value = false;
  }
}

/** A closed account (the trainee has left) can still pay what is due. */
const canPay = (a: FeeAccount) => a.account_status === 'OPEN' || Number(a.balance) > 0;
const searchAccounts = searchWhileTyping(async (q) => {
  if (!auth.activeOrgId || instituteId.value === null) return;
  accounts.value = mergeById(accounts.value, (await api.listFeeAccounts(auth.activeOrgId, instituteId.value, { q })).feeAccounts.filter(canPay));
});

async function loadAccounts(): Promise<void> {
  accounts.value = [];
  if (!auth.activeOrgId || instituteId.value === null || !canCollect.value) return;
  try {
    const result = await api.listFeeAccounts(auth.activeOrgId, instituteId.value);
    accounts.value = result.feeAccounts.filter(canPay);
  } catch {
    accounts.value = [];
  }
}

async function loadPayments(): Promise<void> {
  paymentError.value = null;
  if (!auth.activeOrgId || instituteId.value === null || !canView.value) {
    payments.value = [];
    receipts.value = [];
    return;
  }
  paymentsLoading.value = true;
  try {
    const [paymentResult, receiptResult] = await Promise.all([
      api.listFeePayments(auth.activeOrgId, instituteId.value, { q: paymentSearch.value.trim() || undefined }),
      api.listFeeReceipts(auth.activeOrgId, instituteId.value),
    ]);
    payments.value = paymentResult.payments;
    receipts.value = receiptResult.receipts;
  } catch (err) {
    paymentError.value = err;
  } finally {
    paymentsLoading.value = false;
  }
}

async function openDrawer(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  drawerError.value = null;
  working.value = true;
  try {
    await api.openCashDrawer(auth.activeOrgId, instituteId.value, {
      opening_balance: openingBalance.value.trim() ? Number(openingBalance.value) : 0,
    });
    paidId.value = null;
    success.value = t('Cash drawer opened.');
    openingBalance.value = '0';
    await loadCurrentDrawer();
    await loadDrawers();
  } catch (err) {
    drawerError.value = err;
  } finally {
    working.value = false;
  }
}

async function addMovement(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null || !currentDrawer.value) return;
  drawerError.value = null;
  if (!movementAmount.value.trim() || !movementReason.value.trim()) {
    drawerError.value = new Error(t('Enter an amount and a reason.'));
    return;
  }
  working.value = true;
  try {
    await api.addDrawerMovement(auth.activeOrgId, instituteId.value, currentDrawer.value.id, {
      movement_type: movementType.value,
      amount: Number(movementAmount.value),
      reason: movementReason.value.trim(),
    });
    paidId.value = null;
    success.value = t('Cash drawer movement recorded.');
    movementAmount.value = '';
    movementReason.value = '';
    await loadCurrentDrawer();
    await loadDrawers();
  } catch (err) {
    drawerError.value = err;
  } finally {
    working.value = false;
  }
}

async function closeDrawer(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null || !currentDrawer.value) return;
  drawerError.value = null;
  if (!closingBalance.value.trim()) {
    drawerError.value = new Error(t('Enter the actual closing balance.'));
    return;
  }
  working.value = true;
  try {
    const result = await api.closeCashDrawer(auth.activeOrgId, instituteId.value, currentDrawer.value.id, {
      actual_closing_balance: Number(closingBalance.value),
      closing_note: closingNote.value.trim() || undefined,
    });
    paidId.value = null;
    success.value = t('Cash drawer closed. Difference: {amount}', { amount: result.difference_amount });
    closingBalance.value = '';
    closingNote.value = '';
    await loadCurrentDrawer();
    await loadDrawers();
  } catch (err) {
    drawerError.value = err;
  } finally {
    working.value = false;
  }
}

async function togglePaymentForm(): Promise<void> {
  showPayment.value = !showPayment.value;
  paymentError.value = null;
  if (!showPayment.value) return;
  accountId.value = '';
  amount.value = '';
  method.value = 'CASH';
  reference.value = '';
  payerName.value = '';
  paymentDate.value = '';
  idempotencyKey.value = newIdempotencyKey();
  await Promise.all([loadAccounts(), loadCurrentDrawer()]);
}

async function savePayment(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  paymentError.value = null;
  if (!accountId.value || !amount.value.trim()) {
    paymentError.value = new Error(t('Choose a fee account and enter an amount.'));
    return;
  }
  if (method.value !== 'CASH' && !reference.value.trim()) {
    paymentError.value = new Error(t('Non-cash payments need a reference number.'));
    return;
  }
  if (advance.value > 0 && !advanceAgreed.value) {
    paymentError.value = new Error(t('The amount is more than the dues. Check it, or tick that the rest is an advance.'));
    return;
  }
  working.value = true;
  try {
    const result = await api.createFeePayment(auth.activeOrgId, instituteId.value, {
      student_fee_account_id: Number(accountId.value),
      amount: Number(amount.value),
      payment_method: method.value as FeePayment['payment_method'],
      reference_number: reference.value.trim() || null,
      payer_name: payerName.value.trim() || null,
      payment_date: paymentDate.value || undefined,
      idempotency_key: idempotencyKey.value,
    });
    success.value = t('Payment received. Receipt: {number}', { number: result.receiptNumber ?? '—' });
    paidId.value = result.paymentId;
    showPayment.value = false;
    await Promise.all([loadPayments(), loadAccounts(), loadCurrentDrawer(), loadDrawers()]);
  } catch (err) {
    paymentError.value = err;
  } finally {
    working.value = false;
  }
}

async function openPayment(payment: FeePayment): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  selectedPayment.value = payment;
  paymentDetail.value = null;
  detailError.value = null;
  detailLoading.value = true;
  try {
    const result = await api.getFeePayment(auth.activeOrgId, instituteId.value, payment.id);
    paymentDetail.value = result;
  } catch (err) {
    detailError.value = err;
  } finally {
    detailLoading.value = false;
  }
}

onMounted(() => {
  void loadCurrentDrawer();
  void loadDrawers();
  void loadPayments();
});

watch(
  () => [auth.activeOrgId, auth.activeInstituteId],
  () => {
    paidId.value = null;
    success.value = '';
    showPayment.value = false;
    openingBalance.value = '0';
    selectedPayment.value = null;
    paymentDetail.value = null;
    void loadCurrentDrawer();
    void loadDrawers();
    void loadPayments();
  },
);
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('Fee collection') }}</h1>
        <p class="m-0 mt-1">{{ auth.activeInstitute?.official_name ?? t('No institute selected') }}</p>
      </div>
      <Button v-if="canCollect && instituteId !== null" :label="showPayment ? t('Close form') : t('Collect payment')" @click="togglePaymentForm" />
    </div>

    <Card v-if="instituteId === null">
      <template #content>
        <p class="m-0">{{ t('Select an institute in the header to collect fees.') }}</p>
      </template>
    </Card>

    <Card v-else-if="!canView">
      <template #content>
        <p class="m-0">{{ t('You do not have permission to view fee collection for this institute.') }}</p>
      </template>
    </Card>

    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">
        <div class="flex flex-wrap align-items-center gap-3">
          <span>{{ success }}</span>
          <Button v-if="paidId !== null" as="router-link" size="small" :to="{ name: 'fee-receipt', params: { paymentId: paidId } }" :label="t('View and print receipt')" />
        </div>
      </Message>
      <FormAlert :error="error" />

      <Card v-if="showPayment && canCollect">
        <template #title>{{ t('Collect payment') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <p class="m-0 text-sm">{{ t('Cash payments need an open cash drawer for you. Non-cash payments need a reference number.') }}</p>
            <FormAlert :error="paymentError" />
            <form class="grid formgrid" novalidate data-testid="payment-form" @submit.prevent="savePayment">
              <div class="field col-12 md:col-6">
                <label for="pay-account">{{ t('Fee account *') }}</label>
                <Select v-model="accountId" input-id="pay-account" filter @filter="searchAccounts" :options="accountOptions" option-label="label" option-value="value" :placeholder="t('Select fee account')" />
              </div>
              <div class="field col-12 md:col-3">
                <label for="pay-amount">{{ t('Amount *') }}</label>
                <InputText id="pay-amount" v-model="amount" type="number" min="0" step="0.01" fluid />
              </div>
              <div class="field col-12 md:col-3">
                <label for="pay-method">{{ t('Payment method *') }}</label>
                <Select v-model="method" input-id="pay-method" :options="methodOptions" option-label="label" option-value="value" />
              </div>
              <div class="field col-12 md:col-4">
                <label for="pay-ref">{{ t('Reference number') }}</label>
                <InputText id="pay-ref" v-model="reference" maxlength="100" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="pay-payer">{{ t('Payer name') }}</label>
                <InputText id="pay-payer" v-model="payerName" maxlength="150" fluid />
              </div>
              <div class="field col-12 md:col-4">
                <label for="pay-date">{{ t('Payment date') }}</label>
                <InputText id="pay-date" v-model="paymentDate" type="date" fluid />
              </div>
              <div v-if="advance > 0" class="field col-12 flex align-items-center gap-2">
                <Checkbox v-model="advanceAgreed" input-id="pay-advance" binary />
                <label for="pay-advance" class="m-0">{{ t('₹{amount} is more than the dues; keep it as an advance', { amount: advance.toFixed(2) }) }}</label>
              </div>
              <div class="col-12 flex flex-wrap gap-2">
                <Button type="submit" :label="working ? t('Saving…') : t('Save payment')" :disabled="working" />
                <Button type="button" severity="secondary" :label="t('Cancel')" @click="showPayment = false" />
              </div>
            </form>
          </div>
        </template>
      </Card>

      <template v-if="canCollect">
        <Card>
          <template #title>{{ t('Your cash drawer') }}</template>
          <template #content>
            <div class="flex flex-column gap-3">
              <FormAlert :error="drawerError" />
              <template v-if="currentDrawer">
                <div class="grid">
                  <div class="col-12 md:col-3"><span class="text-sm">{{ t('Opening balance') }}:</span> {{ currentDrawer.opening_balance }}</div>
                  <div class="col-12 md:col-3"><span class="text-sm">{{ t('Expected balance') }}:</span> {{ currentDrawer.expected_closing_balance ?? currentDrawer.current_expected_balance ?? '—' }}</div>
                  <div class="col-12 md:col-3"><span class="text-sm">{{ t('Opened at') }}:</span> {{ formatDate(currentDrawer.opened_at) }}</div>
                </div>

                <h3 class="m-0">{{ t('Record movement') }}</h3>
                <form class="grid formgrid" novalidate @submit.prevent="addMovement">
                  <div class="field col-12 md:col-3">
                    <label for="mv-type" class="text-sm">{{ t('Movement type') }}</label>
                    <Select v-model="movementType" input-id="mv-type" :options="movementTypeOptions" option-label="label" option-value="value" />
                  </div>
                  <div class="field col-12 md:col-2">
                    <label for="mv-amount" class="text-sm">{{ t('Amount *') }}</label>
                    <InputText id="mv-amount" v-model="movementAmount" type="number" min="0" step="0.01" fluid />
                  </div>
                  <div class="field col-12 md:col-4">
                    <label for="mv-reason" class="text-sm">{{ t('Reason *') }}</label>
                    <InputText id="mv-reason" v-model="movementReason" maxlength="255" fluid />
                  </div>
                  <div class="field col-12 md:col-3 flex align-items-end">
                    <Button type="submit" :label="t('Add movement')" :disabled="working" />
                  </div>
                </form>

                <h3 class="m-0">{{ t('Close drawer') }}</h3>
                <form class="grid formgrid" novalidate @submit.prevent="closeDrawer">
                  <div class="field col-12 md:col-3">
                    <label for="cl-balance" class="text-sm">{{ t('Actual closing balance *') }}</label>
                    <InputText id="cl-balance" v-model="closingBalance" type="number" min="0" step="0.01" fluid />
                  </div>
                  <div class="field col-12 md:col-6">
                    <label for="cl-note" class="text-sm">{{ t('Closing note') }}</label>
                    <InputText id="cl-note" v-model="closingNote" maxlength="1000" fluid />
                    <small>{{ t('A cash difference needs a note.') }}</small>
                  </div>
                  <div class="field col-12 md:col-3 flex align-items-end">
                    <Button type="submit" severity="danger" :label="t('Close drawer')" :disabled="working" />
                  </div>
                </form>

                <h3 class="m-0">{{ t('Movements') }}</h3>
                <p v-if="currentDrawer.movements.length === 0" class="m-0">{{ t('No movements yet.') }}</p>
                <DataTable v-else :value="currentDrawer.movements" paginator :rows="15" :always-show-paginator="false">
                  <Column :header="t('Type')"><template #body="{ data }">{{ t(data.movement_type.replaceAll('_', ' ')) }}</template></Column>
                  <Column :header="t('Amount')"><template #body="{ data }">{{ data.amount }}</template></Column>
                  <Column :header="t('Reason')"><template #body="{ data }">{{ data.reason ?? '—' }}</template></Column>
                  <Column :header="t('Date')"><template #body="{ data }">{{ formatDate(data.created_at) }}</template></Column>
                </DataTable>
              </template>
              <form v-else class="flex flex-wrap align-items-end gap-2" novalidate @submit.prevent="openDrawer">
                <div class="field m-0">
                  <label for="dr-open" class="text-sm">{{ t('Opening balance *') }}</label>
                  <InputText id="dr-open" v-model="openingBalance" type="number" min="0" step="0.01" fluid />
                </div>
                <Button type="submit" :label="working ? t('Saving…') : t('Open cash drawer')" :disabled="working" />
              </form>
            </div>
          </template>
        </Card>
      </template>

      <Card>
        <template #title>{{ t('Payments') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <FormAlert :error="showPayment ? null : paymentError" />
            <form class="flex flex-wrap align-items-end gap-2" @submit.prevent="loadPayments">
              <div class="field m-0">
                <label for="pay-search" class="text-sm">{{ t('Search') }}</label>
                <InputText id="pay-search" v-model="paymentSearch" :placeholder="t('Student, code, payment or reference number')" class="w-20rem max-w-full" />
              </div>
              <Button type="submit" severity="secondary" :label="t('Search')" :disabled="paymentsLoading" />
            </form>
            <p v-if="paymentsLoading && payments.length === 0" class="m-0">{{ t('Loading…') }}</p>
            <p v-else-if="payments.length === 0" class="m-0">{{ t('No payments yet.') }}</p>
            <DataTable v-else :value="payments" paginator :rows="15" :always-show-paginator="false" selectionMode="single" :metaKeySelection="false" @row-select="(e) => openPayment(e.data)">
              <Column :header="t('Payment number')"><template #body="{ data }"><code>{{ data.payment_number }}</code></template></Column>
              <Column :header="t('Student')"><template #body="{ data }">{{ data.student_name }} ({{ data.student_code }})</template></Column>
              <Column :header="t('Amount')"><template #body="{ data }">{{ data.amount }}</template></Column>
              <Column :header="t('Method')"><template #body="{ data }">{{ t(data.payment_method.replaceAll('_', ' ')) }}</template></Column>
              <Column :header="t('Reference')"><template #body="{ data }">{{ data.reference_number ?? '—' }}</template></Column>
              <Column :header="t('Receipt')"><template #body="{ data }">{{ data.receipt_number ?? '—' }}</template></Column>
              <Column :header="t('Status')"><template #body="{ data }"><Tag :value="t(data.status)" :severity="data.status === 'POSTED' ? 'success' : 'danger'" /></template></Column>
              <Column :header="t('Date')"><template #body="{ data }">{{ formatDate(data.payment_date) }}</template></Column>
            </DataTable>
          </div>
        </template>
      </Card>

      <Card v-if="selectedPayment" v-reveal="selectedPayment.id">
        <template #title>
          <div class="flex flex-wrap align-items-center justify-content-between gap-2">
            <span>{{ t('Payment') }} {{ paymentDetail?.payment.payment_number ?? selectedPayment.payment_number }}</span>
            <Button size="small" severity="secondary" :label="t('Close')" @click="selectedPayment = null" />
          </div>
        </template>
        <template #content>
          <div class="flex flex-column gap-3">
            <FormAlert :error="detailError" />
            <p v-if="detailLoading" class="m-0">{{ t('Loading…') }}</p>
            <template v-else-if="paymentDetail">
              <div class="grid">
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Amount') }}:</span> {{ paymentDetail.payment.amount }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Method') }}:</span> {{ t(paymentDetail.payment.payment_method.replaceAll('_', ' ')) }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Collected by') }}:</span> {{ paymentDetail.payment.collected_by_name ?? '—' }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Receipt number') }}:</span> {{ paymentDetail.receipt?.receipt_number ?? '—' }}</div>
                <div class="col-12 md:col-4"><span class="text-sm">{{ t('Receipt status') }}:</span> {{ paymentDetail.receipt ? t(paymentDetail.receipt.status) : '—' }}</div>
                <div class="col-12 md:col-4">
                  <Button v-if="paymentDetail.receipt" as="router-link" size="small" :to="{ name: 'fee-receipt', params: { paymentId: paymentDetail.payment.id } }" :label="t('View and print receipt')" />
                </div>
              </div>
              <h3 class="m-0">{{ t('Allocations') }}</h3>
              <p v-if="paymentDetail.allocations.length === 0" class="m-0">{{ t('No allocations.') }}</p>
              <DataTable v-else :value="paymentDetail.allocations">
                <Column :header="t('Head')"><template #body="{ data }">{{ data.head_code }} — {{ data.head_name }}</template></Column>
                <Column :header="t('Amount')"><template #body="{ data }">{{ data.allocated_amount }}</template></Column>
              </DataTable>
            </template>
          </div>
        </template>
      </Card>

      <Card>
        <template #title>{{ t('Cash drawers') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <p v-if="drawers.length === 0" class="m-0">{{ t('No cash drawer sessions yet.') }}</p>
            <DataTable v-else :value="drawers" paginator :rows="15" :always-show-paginator="false" selection-mode="single" :meta-key-selection="false" @row-select="viewDrawer($event.data)">
              <Column :header="t('Opened by')"><template #body="{ data }">{{ data.opened_by_name }}</template></Column>
              <Column :header="t('Opened at')"><template #body="{ data }">{{ formatDate(data.opened_at) }}</template></Column>
              <Column :header="t('Opening balance')"><template #body="{ data }">{{ data.opening_balance }}</template></Column>
              <Column :header="t('Expected balance')"><template #body="{ data }">{{ data.status === 'OPEN' ? (data.current_expected_balance ?? '—') : (data.expected_closing_balance ?? '—') }}</template></Column>
              <Column :header="t('Actual balance')"><template #body="{ data }">{{ data.actual_closing_balance ?? '—' }}</template></Column>
              <Column :header="t('Difference')"><template #body="{ data }">{{ data.difference_amount ?? '—' }}</template></Column>
              <Column :header="t('Status')"><template #body="{ data }"><Tag :value="t(data.status)" :severity="data.status === 'OPEN' ? 'success' : 'secondary'" /></template></Column>
            </DataTable>
            <FormAlert :error="drawerDetailError" />
            <p v-if="drawerDetailLoading" class="m-0">{{ t('Loading…') }}</p>
            <template v-else-if="drawerDetail">
              <div class="flex flex-wrap gap-4 text-sm">
                <span>{{ t('Opening balance') }}: {{ drawerDetail.summary.opening_balance }}</span>
                <span>{{ t('Cash in') }}: {{ drawerDetail.summary.cash_in }}</span>
                <span>{{ t('Cash out') }}: {{ drawerDetail.summary.cash_out }}</span>
                <span>{{ t('Expected balance') }}: {{ drawerDetail.summary.expected_closing_balance }}</span>
                <span>{{ t('Actual balance') }}: {{ drawerDetail.summary.actual_closing_balance ?? '—' }}</span>
                <span>{{ t('Difference') }}: {{ drawerDetail.summary.difference_amount ?? '—' }}</span>
              </div>
              <p v-if="drawerDetail.movements.length === 0" class="m-0">{{ t('No movements in this drawer session.') }}</p>
              <DataTable v-else :value="drawerDetail.movements" paginator :rows="15" :always-show-paginator="false">
                <Column :header="t('Type')"><template #body="{ data }">{{ t(data.movement_type.replaceAll('_', ' ')) }}</template></Column>
                <Column :header="t('Amount')"><template #body="{ data }">{{ data.amount }}</template></Column>
                <Column :header="t('Reason')"><template #body="{ data }">{{ data.reason ?? '—' }}</template></Column>
                <Column :header="t('By')"><template #body="{ data }">{{ data.created_by_name ?? '—' }}</template></Column>
                <Column :header="t('Date')"><template #body="{ data }">{{ formatDate(data.created_at) }}</template></Column>
              </DataTable>
            </template>
          </div>
        </template>
      </Card>

      <Card>
        <template #title>{{ t('Receipts') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <p v-if="receipts.length === 0" class="m-0">{{ t('No receipts yet.') }}</p>
            <DataTable v-else :value="receipts" paginator :rows="15" :always-show-paginator="false">
              <Column :header="t('Receipt number')"><template #body="{ data }"><code>{{ data.receipt_number }}</code></template></Column>
              <Column :header="t('Student')"><template #body="{ data }">{{ data.student_name_snapshot }}</template></Column>
              <Column :header="t('Amount')"><template #body="{ data }">{{ data.received_amount }}</template></Column>
              <Column :header="t('Method')"><template #body="{ data }">{{ t(data.payment_method.replaceAll('_', ' ')) }}</template></Column>
              <Column :header="t('Status')"><template #body="{ data }"><Tag :value="t(data.status)" :severity="data.status === 'ISSUED' ? 'success' : 'danger'" /></template></Column>
              <Column :header="t('Issued at')"><template #body="{ data }">{{ formatDate(data.issued_at) }}</template></Column>
              <Column :header="t('Print count')"><template #body="{ data }">{{ data.print_count }}</template></Column>
              <Column>
                <template #body="{ data }"><Button as="router-link" variant="text" size="small" :to="{ name: 'fee-receipt', params: { paymentId: data.fee_payment_id } }" :label="t('View')" /></template>
              </Column>
            </DataTable>
          </div>
        </template>
      </Card>
    </template>
  </section>
</template>
