<script setup lang="ts">
import { ref, watch } from 'vue';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Tag from 'primevue/tag';
import { api } from '../api';
import type { SeatReservation } from '../api/types';
import FormAlert from './FormAlert.vue';
import { t } from '../i18n';

const props = defineProps<{ orgId: number; instituteId: number; sessionId: number; revision: number }>();
const data = ref<SeatReservation | null>(null);
const error = ref<unknown>(null);

let latest = 0;
watch(() => [props.orgId, props.instituteId, props.sessionId, props.revision], async () => {
  const ticket = ++latest;
  error.value = null;
  try {
    const result = await api.seatReservation(props.orgId, props.instituteId, props.sessionId);
    if (ticket === latest) data.value = result;
  } catch (err) {
    if (ticket === latest) {
      data.value = null;
      error.value = err;
    }
  }
}, { immediate: true });
</script>

<template>
  <Card v-if="error || (data && data.trades.length > 0)" data-testid="seat-reservation">
    <template #title>{{ t('Seats by reservation category') }}</template>
    <template #content>
      <div class="flex flex-column gap-3">
        <FormAlert :error="error" />
        <template v-if="data">
          <p v-if="!data.rules_known" class="m-0">{{ t('The reservation percentages of this year are not entered yet. Ask the platform team.') }}</p>
          <template v-else>
            <p class="m-0">{{ t('Admissions that hold a seat, of the seats by percentage. This is a guide: the seat table of the counselling board decides.') }}</p>
            <DataTable :value="data.trades" scrollable>
              <Column :header="t('Trade')"><template #body="{ data: row }">{{ row.trade_name }}</template></Column>
              <Column :header="t('All seats')"><template #body="{ data: row }">{{ t('{count} of {limit}', { count: row.taken, limit: row.seats }) }}</template></Column>
              <Column v-for="(c, i) in data.trades[0]!.categories" :key="c.id" :header="c.code">
                <template #body="{ data: row }">
                  <Tag v-if="row.categories[i].taken > row.categories[i].seats" severity="warn" :value="t('{count} of {limit}', { count: row.categories[i].taken, limit: row.categories[i].seats })" />
                  <span v-else>{{ t('{count} of {limit}', { count: row.categories[i].taken, limit: row.categories[i].seats }) }}</span>
                </template>
              </Column>
              <Column v-for="(q, i) in data.trades[0]!.quotas" :key="`q${q.id}`" :header="q.name">
                <template #body="{ data: row }">{{ t('{count} of {limit}', { count: row.quotas[i].taken, limit: row.quotas[i].seats }) }}</template>
              </Column>
            </DataTable>
            <small>{{ t('Source: {source}', { source: data.sources.join('; ') }) }}</small>
          </template>
        </template>
      </div>
    </template>
  </Card>
</template>
