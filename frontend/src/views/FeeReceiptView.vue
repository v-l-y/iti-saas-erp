<script setup lang="ts">
import Button from 'primevue/button';
import Card from 'primevue/card';
import Message from 'primevue/message';
import { computed, nextTick, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '../api';
import { API_BASE_URL } from '../api/client';
import type { ReceiptDetail } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import { amountInWords, formatDate } from '../format';
import { t } from '../i18n';
import { useAuthStore } from '../stores/auth';

const route = useRoute();
const auth = useAuthStore();
const detail = ref<ReceiptDetail | null>(null);
const error = ref<unknown>(null);
const working = ref(false);

const paymentId = computed(() => Number(route.params.paymentId));
const isVoid = computed(() => detail.value?.receipt.status === 'VOID');
// The first paper is the original; every later one says so.
const isDuplicate = ref(false);

async function load(): Promise<void> {
  if (!auth.activeOrgId || !auth.activeInstituteId) return;
  error.value = null;
  try {
    detail.value = await api.getPaymentReceipt(auth.activeOrgId, auth.activeInstituteId, paymentId.value);
    isDuplicate.value = detail.value.receipt.print_count > 0;
  } catch (err) {
    error.value = err;
  }
}

async function print(): Promise<void> {
  if (!auth.activeOrgId || !auth.activeInstituteId || !detail.value) return;
  error.value = null;
  working.value = true;
  try {
    const { receipt } = await api.printPaymentReceipt(auth.activeOrgId, auth.activeInstituteId, paymentId.value);
    detail.value.receipt.print_count = receipt.print_count;
    isDuplicate.value = receipt.print_count > 1;
    await nextTick();
    window.print();
    isDuplicate.value = true;
  } catch (err) {
    error.value = err;
  } finally {
    working.value = false;
  }
}

onMounted(() => void load());
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-center justify-content-between gap-3 no-print">
      <Button as="router-link" :to="{ name: 'fee-collection' }" variant="text" size="small" :label="t('Back')" />
      <div v-if="detail && !isVoid" class="flex align-items-center gap-3">
        <span class="text-sm">{{ t('Print count') }}: {{ detail.receipt.print_count }}</span>
        <Button :label="t('Print')" :disabled="working" @click="print" />
      </div>
    </div>
    <div v-if="error" class="no-print"><FormAlert :error="error" /></div>

    <Card v-if="detail" data-testid="receipt">
      <template #content>
        <div class="flex flex-column gap-3">
          <div class="text-center">
            <img v-if="detail.institute.logo_url" :src="`${API_BASE_URL}${detail.institute.logo_url}`" alt="" class="receipt-logo" />
            <h1 class="m-0 text-2xl">{{ detail.institute.official_name }}</h1>
            <div>{{ detail.institute.organization_name }}</div>
            <div class="text-sm">
              {{ detail.institute.address_line }}, {{ detail.institute.village_city }}, {{ detail.institute.district_name }}, {{ detail.institute.state_name }} {{ detail.institute.pin_code }}
            </div>
            <div class="text-sm">
              {{ t('MIS code') }}: {{ detail.institute.mis_code }}<template v-if="detail.institute.contact_number"> · {{ t('Phone') }}: {{ detail.institute.contact_number }}</template><template v-if="detail.institute.email"> · {{ detail.institute.email }}</template>
            </div>
            <h2 class="mt-3 mb-0 text-xl">{{ t('Fee receipt') }}<template v-if="isDuplicate"> ({{ t('Duplicate') }})</template></h2>
          </div>
          <Message v-if="isVoid" severity="error" :closable="false">{{ t('This receipt is cancelled: {reason}', { reason: detail.receipt.void_reason ?? '' }) }}</Message>
          <div class="grid">
            <div class="col-6">{{ t('Receipt number') }}: <strong>{{ detail.receipt.receipt_number }}</strong></div>
            <div class="col-6 text-right">{{ t('Date: {date}', { date: formatDate(detail.payment.payment_date) }) }}</div>
            <div class="col-6">{{ t('Trainee') }}: <strong>{{ detail.receipt.student_name_snapshot }}</strong> ({{ detail.payment.student_code }})</div>
            <div class="col-6 text-right">{{ t('Trade') }}: {{ detail.receipt.trade_snapshot }}</div>
            <div v-if="detail.payment.payer_name" class="col-12">{{ t('Payer name') }}: {{ detail.payment.payer_name }}</div>
          </div>
          <table class="w-full receipt-table">
            <thead>
              <tr><th class="text-left">{{ t('Fee head') }}</th><th class="text-right">{{ t('Amount') }}</th></tr>
            </thead>
            <tbody>
              <tr v-for="line in detail.allocations" :key="line.id"><td>{{ line.head_name }}</td><td class="text-right">₹{{ line.allocated_amount }}</td></tr>
              <tr class="font-bold"><td>{{ t('Total') }}</td><td class="text-right">₹{{ detail.receipt.received_amount }}</td></tr>
            </tbody>
          </table>
          <div>{{ amountInWords(detail.receipt.received_amount) }}</div>
          <div>{{ t('Method') }}: {{ t(detail.receipt.payment_method.replaceAll('_', ' ')) }}<template v-if="detail.receipt.payment_reference"> · {{ t('Reference number') }}: {{ detail.receipt.payment_reference }}</template></div>
          <div class="flex justify-content-between mt-6">
            <span>{{ t('Collected by') }}: {{ detail.payment.collected_by_name ?? '—' }}</span>
            <span>{{ t('Signature and stamp') }}</span>
          </div>
        </div>
      </template>
    </Card>
  </section>
</template>

<style scoped>
.receipt-logo {
  max-width: 12rem;
  max-height: 5rem;
}
.receipt-table {
  border-collapse: collapse;
}
.receipt-table th,
.receipt-table td {
  border: 1px solid #b8c4c9;
  padding: 0.4rem 0.6rem;
}
</style>
