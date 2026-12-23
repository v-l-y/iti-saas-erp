<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import Card from 'primevue/card';
import Select from 'primevue/select';
import { api } from '../api';
import type { InvoiceRow } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import InvoiceTable from '../components/InvoiceTable.vue';
import { t } from '../i18n';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const isPlatform = computed(() => auth.user?.userType === 'PLATFORM');
const invoices = ref<InvoiceRow[]>([]);
const status = ref('ISSUED');
const error = ref<unknown>(null);
const loading = ref(false);
const options = computed(() => [{ value: '', label: t('All') }, ...['ISSUED', 'PAID', 'VOID'].map((s) => ({ value: s, label: t(s) }))]);

async function load(): Promise<void> {
  if (!isPlatform.value) return;
  error.value = null;
  loading.value = true;
  try {
    invoices.value = (await api.listInvoices(status.value)).invoices;
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

onMounted(() => void load());
</script>

<template>
  <section class="flex flex-column gap-3">
    <div>
      <h1 class="m-0">{{ t('Invoices') }}</h1>
      <p class="m-0 mt-1">{{ t('Issue a new invoice from the list of organizations, with Renew.') }}</p>
    </div>
    <FormAlert :error="error" />
    <Card>
      <template #content>
        <p v-if="!isPlatform" class="m-0">{{ t('Only platform administrators can see this page.') }}</p>
        <div v-else class="flex flex-column gap-3">
          <div class="flex flex-column gap-1 md:col-3 p-0">
            <label for="invoice-status">{{ t('Status') }}</label>
            <Select v-model="status" input-id="invoice-status" :options="options" :placeholder="options[0]?.label" option-label="label" option-value="value" @update:model-value="load" />
          </div>
          <p v-if="loading && invoices.length === 0" class="m-0">{{ t('Loading…') }}</p>
          <InvoiceTable v-else :invoices="invoices" route-name="platform-invoice" with-organization />
        </div>
      </template>
    </Card>
  </section>
</template>
