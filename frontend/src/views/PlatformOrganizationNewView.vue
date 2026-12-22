<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import Button from 'primevue/button';
import Card from 'primevue/card';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Select from 'primevue/select';
import { api } from '../api';
import type { OrgType, PlanSummary } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import { t } from '../i18n';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const router = useRouter();

const plans = ref<PlanSummary[]>([]);
const plansError = ref<unknown>(null);

const code = ref('');
const legalName = ref('');
const displayName = ref('');
const orgType = ref<OrgType>('SOCIETY');
const planCode = ref('');
const registrationNo = ref('');
const adminEmail = ref('');
const adminMobile = ref('');

const error = ref<unknown>(null);
const saving = ref(false);
const result = ref<{ organizationId: number; invitation: { invitationId: number; token?: string } } | null>(null);

const isPlatform = computed(() => auth.user?.userType === 'PLATFORM');
const chosenPlan = computed(() => plans.value.find((p) => p.code === planCode.value) ?? null);

const orgTypeOptions = computed(() => [
  { value: 'SOCIETY', label: t('Society') },
  { value: 'TRUST', label: t('Trust') },
  { value: 'COMPANY', label: t('Company') },
  { value: 'INDIVIDUAL', label: t('Individual') },
  { value: 'GOVERNMENT', label: t('Government') },
]);
const planOptions = computed(() =>
  plans.value.map((plan) => ({
    value: plan.code,
    label: `${plan.name} — ${plan.currency} ${plan.price} / ${t(plan.billing_cycle)}`,
  })),
);

const inviteLink = computed(() => {
  const token = result.value?.invitation.token;
  if (!token) return '';
  return `${window.location.origin}${router.resolve({ name: 'accept-invitation', query: { token } }).href}`;
});

function nullableText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

async function loadPlans(): Promise<void> {
  plansError.value = null;
  try {
    const res = await api.listPlans();
    plans.value = res.plans;
    if (!planCode.value) planCode.value = res.plans[0]?.code ?? '';
  } catch (err) {
    plansError.value = err;
  }
}

async function save(): Promise<void> {
  error.value = null;
  if (!/^[a-z0-9-]{2,40}$/.test(code.value.trim())) {
    error.value = new Error(t('Enter an organization code (lowercase letters, digits, hyphen).'));
    return;
  }
  if (!planCode.value) {
    error.value = new Error(t('Choose a plan.'));
    return;
  }
  if (!nullableText(adminEmail.value) && !nullableText(adminMobile.value)) {
    error.value = new Error(t('Enter the administrator’s email or mobile.'));
    return;
  }
  saving.value = true;
  try {
    result.value = await api.createOrganization({
      code: code.value.trim(),
      legal_name: legalName.value.trim(),
      display_name: displayName.value.trim(),
      org_type: orgType.value,
      plan_code: planCode.value,
      registration_no: nullableText(registrationNo.value),
      contact_email: nullableText(adminEmail.value),
      admin: { email: nullableText(adminEmail.value), mobile: nullableText(adminMobile.value) },
    });
  } catch (err) {
    error.value = err;
  } finally {
    saving.value = false;
  }
}

onMounted(() => void loadPlans());
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('New organization') }}</h1>
        <p class="m-0 mt-1">{{ t('Create the customer, its subscription and the first administrator invitation.') }}</p>
      </div>
      <Button
        as="router-link"
        :to="{ name: 'platform-organizations' }"
        severity="secondary"
        :label="t('Back to organizations')"
      />
    </div>

    <Card v-if="!isPlatform">
      <template #content>
        <p class="m-0">{{ t('Only platform administrators can see this page.') }}</p>
      </template>
    </Card>

    <template v-else>
      <FormAlert :error="plansError" />

      <Card v-if="result">
        <template #content>
          <Message severity="success" :closable="false" role="status" data-testid="onboard-result">
            <div class="flex flex-column gap-2 align-items-start">
              <span class="font-semibold">
                {{ t('Organization created (ID {id}).', { id: result.organizationId }) }}
                <template v-if="inviteLink">{{ t('Send this link to the administrator (shown only outside production):') }}</template>
                <template v-else>{{ t('The administrator invitation will be delivered by email or SMS.') }}</template>
              </span>
              <div v-if="inviteLink" class="flex flex-wrap align-items-center gap-2">
                <a :href="inviteLink" data-testid="onboard-invite-link" class="text-sm">{{ inviteLink }}</a>
              </div>
              <Button
                as="router-link"
                :to="{ name: 'platform-organizations' }"
                size="small"
                severity="secondary"
                :label="t('Back to organizations')"
              />
            </div>
          </Message>
        </template>
      </Card>

      <Card v-else>
        <template #content>
          <div class="flex flex-column gap-3">
            <FormAlert :error="error" />
            <form class="grid formgrid" novalidate @submit.prevent="save">
              <div class="field col-12 md:col-6">
                <label for="org-code">{{ t('Organization code') }} *</label>
                <InputText id="org-code" v-model="code" type="text" maxlength="40" placeholder="shiksha-society" fluid />
                <small>{{ t('Lowercase letters, digits and hyphen. Cannot be changed later.') }}</small>
              </div>
              <div class="field col-12 md:col-6">
                <label for="org-type">{{ t('Type') }} *</label>
                <Select v-model="orgType" input-id="org-type" data-testid="org-type" :options="orgTypeOptions" option-label="label" option-value="value" />
              </div>
              <div class="field col-12 md:col-6">
                <label for="org-legal-name">{{ t('Legal name') }} *</label>
                <InputText id="org-legal-name" v-model="legalName" type="text" maxlength="200" fluid />
              </div>
              <div class="field col-12 md:col-6">
                <label for="org-display-name">{{ t('Display name') }} *</label>
                <InputText id="org-display-name" v-model="displayName" type="text" maxlength="200" fluid />
              </div>
              <div class="field col-12 md:col-6">
                <label for="org-plan">{{ t('Plan') }} *</label>
                <Select v-model="planCode" input-id="org-plan" data-testid="org-plan" :options="planOptions" option-label="label" option-value="value" />
                <small v-if="chosenPlan">
                  <template v-if="chosenPlan.trial_days > 0">{{ t('Trial of {days} days, then billing.', { days: chosenPlan.trial_days }) }}</template>
                  <template v-else>{{ t('Billing starts today.') }}</template>
                </small>
              </div>
              <div class="field col-12 md:col-6">
                <label for="org-registration">{{ t('Registration number') }}</label>
                <InputText id="org-registration" v-model="registrationNo" type="text" maxlength="100" fluid />
              </div>
              <div class="field col-12 md:col-6">
                <label for="org-admin-email">{{ t('Administrator email') }}</label>
                <InputText id="org-admin-email" v-model="adminEmail" type="email" maxlength="191" fluid />
              </div>
              <div class="field col-12 md:col-6">
                <label for="org-admin-mobile">{{ t('Administrator mobile') }}</label>
                <InputText id="org-admin-mobile" v-model="adminMobile" type="tel" maxlength="10" fluid />
                <small>{{ t('Email or mobile, at least one.') }}</small>
              </div>
              <div class="col-12 flex flex-wrap gap-2">
                <Button
                  type="submit"
                  data-testid="onboard-submit"
                  :label="saving ? t('Saving…') : t('Create organization')"
                  :disabled="saving"
                />
                <Button as="router-link" :to="{ name: 'platform-organizations' }" severity="secondary" :label="t('Cancel')" />
              </div>
            </form>
          </div>
        </template>
      </Card>
    </template>
  </section>
</template>
