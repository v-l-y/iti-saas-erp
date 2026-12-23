<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Select from 'primevue/select';
import Tag from 'primevue/tag';
import { api } from '../api';
import type { PlanSummary, PlatformOrganization } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import { t } from '../i18n';
import { useAuthStore } from '../stores/auth';
import { formatDate } from '../format';

const auth = useAuthStore();

const organizations = ref<PlatformOrganization[]>([]);
const loading = ref(false);
const error = ref<unknown>(null);

const isPlatform = computed(() => auth.user?.userType === 'PLATFORM');

async function load(): Promise<void> {
  if (!isPlatform.value) return;
  error.value = null;
  loading.value = true;
  try {
    const result = await api.listPlatformOrganizations();
    organizations.value = result.organizations;
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

const plans = ref<PlanSummary[]>([]);
const renewing = ref<PlatformOrganization | null>(null);
const renewPlan = ref('');
const paymentReference = ref('');
const renewError = ref<unknown>(null);
const saving = ref(false);
const success = ref('');
const planOptions = computed(() => plans.value.map((p) => ({ value: p.code, label: `${p.name} — ₹${p.price} / ${t(p.billing_cycle)}` })));

async function openRenew(org: PlatformOrganization): Promise<void> {
  renewing.value = org;
  renewError.value = null;
  success.value = '';
  paymentReference.value = '';
  renewPlan.value = '';
  try {
    plans.value = (await api.listPlans()).plans;
    // After a trial the platform admin has to choose the paid plan.
    if (org.status !== 'TRIAL' && plans.value.some((p) => p.code === org.plan_code)) renewPlan.value = org.plan_code!;
  } catch (err) {
    renewError.value = err;
  }
}

async function renew(): Promise<void> {
  const org = renewing.value;
  if (!org?.current_period_end) return;
  renewError.value = null;
  if (!renewPlan.value) {
    renewError.value = new Error(t('Choose a plan.'));
    return;
  }
  saving.value = true;
  try {
    const { subscription } = await api.renewSubscription(org.id, {
      plan_code: renewPlan.value,
      expected_period_end: org.current_period_end,
      payment_reference: paymentReference.value.trim() || null,
    });
    success.value = t('{name} is renewed until {date}.', { name: org.display_name, date: formatDate(subscription.current_period_end) });
    renewing.value = null;
    await load();
  } catch (err) {
    renewError.value = err;
  } finally {
    saving.value = false;
  }
}

onMounted(() => void load());
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('All organizations') }}</h1>
        <p class="m-0 mt-1">{{ t('Every customer on the platform, with its plan and subscription status.') }}</p>
      </div>
      <Button
        as="router-link"
        :to="{ name: 'platform-organization-new' }"
        data-testid="onboard-org"
        :label="t('New organization')"
      />
    </div>

    <Card v-if="!isPlatform">
      <template #content>
        <p class="m-0">{{ t('Only platform administrators can see this page.') }}</p>
      </template>
    </Card>

    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
      <FormAlert :error="error" />
      <Card v-if="renewing">
        <template #title>{{ t('Renew subscription') }}: {{ renewing.display_name }}</template>
        <template #content>
          <form class="flex flex-column gap-3" novalidate data-testid="renew-form" @submit.prevent="renew">
            <p class="m-0">{{ t('A paid period continues from its last day. After a trial or an ended subscription the new period starts today.') }}</p>
            <FormAlert :error="renewError" />
            <div class="field m-0">
              <label for="renew-plan">{{ t('Plan') }}</label>
              <Select v-model="renewPlan" input-id="renew-plan" data-testid="renew-plan" :options="planOptions" option-label="label" option-value="value" :placeholder="t('Choose a plan.')" fluid />
              <small>{{ t('Paid plans are added under Platform masters.') }}</small>
            </div>
            <div class="field m-0">
              <label for="renew-reference">{{ t('Payment reference') }}</label>
              <InputText id="renew-reference" v-model="paymentReference" maxlength="100" fluid />
            </div>
            <div class="flex flex-wrap gap-2">
              <Button type="submit" :label="saving ? t('Saving…') : t('Renew')" :disabled="saving" />
              <Button type="button" severity="secondary" :label="t('Cancel')" @click="renewing = null" />
            </div>
          </form>
        </template>
      </Card>
      <Card>
        <template #content>
          <div class="flex flex-column gap-3">
            <p v-if="loading && organizations.length === 0" class="m-0">{{ t('Loading…') }}</p>
            <p v-else-if="organizations.length === 0" class="m-0">{{ t('No organizations yet. Add the first customer.') }}</p>
            <DataTable v-else :value="organizations" data-testid="platform-organizations">
              <Column :header="t('Organization')">
                <template #body="{ data }">
                  <span class="font-semibold">{{ data.display_name }}</span>
                  <div class="text-sm"><code>{{ data.code }}</code></div>
                </template>
              </Column>
              <Column :header="t('Plan')">
                <template #body="{ data }">{{ data.plan_code ?? '—' }}</template>
              </Column>
              <Column :header="t('Subscription')">
                <template #body="{ data }">{{ data.subscription_status ? t(data.subscription_status) : '—' }}</template>
              </Column>
              <Column :header="t('Paid until')">
                <template #body="{ data }">{{ formatDate(data.current_period_end) }}</template>
              </Column>
              <Column :header="t('Status')">
                <template #body="{ data }">
                  <Tag :value="t(data.status)" :severity="data.status === 'ACTIVE' ? 'success' : data.status === 'TRIAL' ? 'info' : 'secondary'" />
                </template>
              </Column>
              <Column :header="t('Actions')">
                <template #body="{ data }">
                  <Button v-if="data.status !== 'CANCELLED' && data.current_period_end" size="small" severity="secondary" :label="t('Renew')" @click="openRenew(data)" />
                </template>
              </Column>
            </DataTable>
          </div>
        </template>
      </Card>
    </template>
  </section>
</template>
