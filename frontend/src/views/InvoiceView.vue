<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Message from 'primevue/message';
import Tag from 'primevue/tag';
import { api } from '../api';
import type { InvoiceDetail, InvoicePayment } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import MasterForm from '../components/MasterForm.vue';
import { formatDate, indianToday } from '../format';
import { t } from '../i18n';
import { useAuthStore } from '../stores/auth';
import type { MasterField } from './masterFields';

const auth = useAuthStore();
const route = useRoute();
// The same page for both sides; only the platform team records money.
const platform = computed(() => route.name === 'platform-invoice');
const invoiceId = computed(() => Number(route.params.invoiceId));

const detail = ref<InvoiceDetail | null>(null);
const error = ref<unknown>(null);
const success = ref('');
const saving = ref(false);
const formError = ref<unknown>(null);
const form = ref<{ kind: 'pay' | 'void' } | { kind: 'cancel'; payment: InvoicePayment } | null>(null);
const values = ref<Record<string, string>>({});

const invoice = computed(() => detail.value?.invoice ?? null);
const open = computed(() => {
  if (!detail.value) return '0.00';
  const paise = (s: string) => Math.round(Number(s) * 100);
  const paid = detail.value.payments.filter((p) => p.status === 'SUCCESS').reduce((n, p) => n + paise(p.amount), 0);
  return ((paise(detail.value.invoice.total) - paid) / 100).toFixed(2);
});
const hasPayments = computed(() => detail.value?.payments.some((p) => p.status === 'SUCCESS') ?? false);

const fields = computed<MasterField[]>(() =>
  form.value?.kind === 'pay'
    ? [
        { key: 'amount', label: 'Amount', type: 'number', required: true, step: '0.01', min: 0.01 },
        { key: 'paid_on', label: 'Received on', type: 'date', required: true },
        { key: 'method', label: 'Method', type: 'select', required: true, options: ['BANK_TRANSFER', 'UPI', 'CHEQUE', 'OTHER'].map((m) => ({ value: m, label: t(m) })) },
        { key: 'reference_number', label: 'Reference number', type: 'text', required: true, maxlength: 100 },
      ]
    : [{ key: 'reason', label: 'Reason', type: 'text', required: true, maxlength: 255 }],
);
const title = computed(() => (form.value?.kind === 'pay' ? 'Record payment' : form.value?.kind === 'cancel' ? 'Cancel payment' : 'Cancel invoice'));

async function load(): Promise<void> {
  error.value = null;
  if (!platform.value && !auth.activeOrgId) return;
  try {
    detail.value = await api.getInvoice(invoiceId.value, platform.value ? undefined : auth.activeOrgId!);
  } catch (err) {
    detail.value = null;
    error.value = err;
  }
}

function openForm(next: NonNullable<typeof form.value>): void {
  form.value = next;
  formError.value = null;
  success.value = '';
  values.value = next.kind === 'pay' ? { amount: open.value, paid_on: indianToday(), method: 'BANK_TRANSFER', reference_number: '' } : { reason: '' };
}

async function submit(): Promise<void> {
  const current = form.value;
  if (!current) return;
  formError.value = null;
  saving.value = true;
  try {
    const v = values.value;
    if (current.kind === 'pay') {
      const result = await api.payInvoice(invoiceId.value, { amount: Number(v.amount), method: v.method!, reference_number: v.reference_number!.trim(), paid_on: v.paid_on! });
      success.value = result.status === 'PAID' ? t('The invoice is paid. The subscription runs until {date}.', { date: formatDate(result.current_period_end) }) : t('Payment recorded. ₹{open} are still open.', { open: result.open });
    } else if (current.kind === 'cancel') {
      await api.cancelInvoicePayment(invoiceId.value, current.payment.id, v.reason!.trim());
      success.value = t('The payment is cancelled and the invoice is open again.');
    } else {
      await api.voidInvoice(invoiceId.value, v.reason!.trim());
      success.value = t('The invoice is cancelled.');
    }
    form.value = null;
    await load();
  } catch (err) {
    formError.value = err;
  } finally {
    saving.value = false;
  }
}

const print = (): void => window.print();

onMounted(() => void load());
watch([invoiceId, () => auth.activeOrgId], () => void load());
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-center justify-content-between gap-3 no-print">
      <Button as="router-link" :to="{ name: platform ? 'platform-invoices' : 'organization' }" variant="text" size="small" :label="t('Back')" />
      <div v-if="invoice" class="flex flex-wrap gap-2">
        <Button :label="t('Print')" severity="secondary" @click="print" />
        <template v-if="platform && invoice.status === 'ISSUED'">
          <Button :label="t('Record payment')" @click="openForm({ kind: 'pay' })" />
          <Button v-if="!hasPayments" severity="danger" :label="t('Cancel invoice')" @click="openForm({ kind: 'void' })" />
        </template>
      </div>
    </div>
    <Message v-if="success" class="no-print" severity="success" :closable="false" role="status">{{ success }}</Message>
    <FormAlert :error="error" />
    <div v-if="form" class="no-print">
      <MasterForm v-model="values" :title="title" :fields="fields" :saving="saving" :error="formError" @submit="submit" @cancel="form = null" />
    </div>

    <Card v-if="invoice" data-testid="invoice">
      <template #content>
        <div class="flex flex-column gap-4">
          <div class="flex flex-wrap justify-content-between gap-3">
            <div>
              <!-- Without a GSTIN of the seller this is no tax invoice. -->
              <h1 class="m-0">{{ invoice.supplier_gstin ? t('Tax invoice') : t('Invoice') }}</h1>
              <p class="m-0 mt-1 font-semibold">{{ invoice.invoice_number }}</p>
            </div>
            <div class="flex flex-column gap-1">
              <span>{{ t('Date: {date}', { date: formatDate(invoice.issued_at) }) }}</span>
              <span>{{ t('Due date') }}: {{ formatDate(invoice.due_date) }}</span>
              <span><Tag :value="t(invoice.status)" :severity="invoice.status === 'PAID' ? 'success' : invoice.status === 'ISSUED' ? 'warn' : 'secondary'" /></span>
            </div>
          </div>
          <Message v-if="invoice.void_reason" severity="warn" :closable="false">{{ t('Reason: {reason}', { reason: invoice.void_reason }) }}</Message>
          <div class="grid">
            <div class="col-12 sm:col-6">
              <div class="text-sm font-semibold">{{ t('Seller') }}</div>
              <div>{{ invoice.supplier_name }}</div>
              <div>{{ invoice.supplier_address }}</div>
              <div v-if="invoice.supplier_gstin">{{ t('GSTIN') }}: {{ invoice.supplier_gstin }}</div>
            </div>
            <div class="col-12 sm:col-6">
              <div class="text-sm font-semibold">{{ t('Billed to') }}</div>
              <div>{{ invoice.billed_name }}</div>
              <div>{{ invoice.billed_address }}</div>
              <div v-if="invoice.billed_gstin">{{ t('GSTIN') }}: {{ invoice.billed_gstin }}</div>
              <div v-if="invoice.supply_state_code">{{ t('Place of supply (state code)') }}: {{ invoice.supply_state_code }}</div>
            </div>
          </div>
          <table class="w-full" style="border-collapse: collapse">
            <tbody>
              <tr>
                <td class="py-2">
                  {{ t('ITI SaaS ERP subscription, plan {plan}', { plan: invoice.plan_name ?? '' }) }}<br />
                  {{ t('{from} to {to}', { from: invoice.period_start, to: invoice.period_end }) }}
                  <span v-if="invoice.sac_code"> · SAC {{ invoice.sac_code }}</span>
                </td>
                <td class="py-2 text-right">₹{{ invoice.subtotal }}</td>
              </tr>
              <template v-if="Number(invoice.igst) > 0">
                <tr><td class="py-1">IGST {{ Number(invoice.gst_rate_pct) }}%</td><td class="py-1 text-right">₹{{ invoice.igst }}</td></tr>
              </template>
              <template v-else-if="Number(invoice.cgst) > 0">
                <tr><td class="py-1">CGST {{ Number(invoice.gst_rate_pct) / 2 }}%</td><td class="py-1 text-right">₹{{ invoice.cgst }}</td></tr>
                <tr><td class="py-1">SGST {{ Number(invoice.gst_rate_pct) / 2 }}%</td><td class="py-1 text-right">₹{{ invoice.sgst }}</td></tr>
              </template>
              <tr class="font-bold"><td class="py-2">{{ t('Total') }}</td><td class="py-2 text-right">₹{{ invoice.total }}</td></tr>
            </tbody>
          </table>
        </div>
      </template>
    </Card>

    <Card v-if="detail && detail.payments.length > 0" class="no-print">
      <template #title>{{ t('Payments') }}</template>
      <template #content>
        <DataTable :value="detail.payments" data-testid="invoice-payments">
          <Column :header="t('Received on')"><template #body="{ data }">{{ formatDate(data.paid_at) }}</template></Column>
          <Column :header="t('Amount')"><template #body="{ data }">₹{{ data.amount }}</template></Column>
          <Column :header="t('Method')"><template #body="{ data }">{{ t(data.method) }}</template></Column>
          <Column :header="t('Reference number')"><template #body="{ data }">{{ data.reference_number ?? '—' }}</template></Column>
          <Column :header="t('Status')">
            <template #body="{ data }">
              <Tag :value="data.status === 'SUCCESS' ? t('Received') : t('CANCELLED')" :severity="data.status === 'SUCCESS' ? 'success' : 'secondary'" />
              <div v-if="data.cancel_reason" class="text-sm">{{ data.cancel_reason }}</div>
            </template>
          </Column>
          <Column v-if="platform" :header="t('Actions')">
            <template #body="{ data }"><Button v-if="data.status === 'SUCCESS'" size="small" severity="danger" :label="t('Cancel payment')" @click="openForm({ kind: 'cancel', payment: data })" /></template>
          </Column>
        </DataTable>
      </template>
    </Card>
  </section>
</template>
