<script setup lang="ts">
import { RouterLink } from 'vue-router';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Tag from 'primevue/tag';
import type { InvoiceRow } from '../api/types';
import { formatDate, indianToday } from '../format';
import { t } from '../i18n';

defineProps<{ invoices: InvoiceRow[]; routeName: string; withOrganization?: boolean }>();

const overdue = (row: InvoiceRow): boolean => row.status === 'ISSUED' && row.due_date !== null && row.due_date < indianToday();
</script>

<template>
  <p v-if="invoices.length === 0" class="m-0">{{ t('No invoices yet.') }}</p>
  <DataTable v-else :value="invoices" paginator :rows="25" :always-show-paginator="false" data-testid="invoices">
    <Column :header="t('Invoice number')">
      <template #body="{ data }"><RouterLink :to="{ name: routeName, params: { invoiceId: data.id } }">{{ data.invoice_number }}</RouterLink></template>
    </Column>
    <Column v-if="withOrganization" :header="t('Organization')"><template #body="{ data }">{{ data.organization_name }}</template></Column>
    <Column :header="t('Plan')"><template #body="{ data }">{{ data.plan_name ?? '—' }}</template></Column>
    <Column :header="t('Period')"><template #body="{ data }">{{ t('{from} to {to}', { from: data.period_start, to: data.period_end }) }}</template></Column>
    <Column :header="t('Total')"><template #body="{ data }">₹{{ data.total }}</template></Column>
    <Column :header="t('Paid')"><template #body="{ data }">₹{{ data.paid }}</template></Column>
    <Column :header="t('Due date')"><template #body="{ data }">{{ formatDate(data.due_date) }}</template></Column>
    <Column :header="t('Status')">
      <template #body="{ data }">
        <Tag :value="overdue(data) ? t('Overdue') : t(data.status)" :severity="data.status === 'PAID' ? 'success' : overdue(data) ? 'danger' : data.status === 'ISSUED' ? 'warn' : 'secondary'" />
      </template>
    </Column>
  </DataTable>
</template>
