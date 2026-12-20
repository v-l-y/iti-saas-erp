<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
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
  <section class="page">
    <div class="page-head">
      <div>
        <h1>{{ t('New organization') }}</h1>
        <p class="muted">{{ t('Create the customer, its subscription and the first administrator invitation.') }}</p>
      </div>
      <RouterLink :to="{ name: 'platform-organizations' }" class="btn btn-secondary">{{ t('Back to organizations') }}</RouterLink>
    </div>

    <div v-if="!isPlatform" class="card">
      <p>{{ t('Only platform administrators can see this page.') }}</p>
    </div>

    <template v-else>
      <FormAlert :error="plansError" />

      <div v-if="result" class="alert alert-success" role="status" data-testid="onboard-result">
        <p class="alert-message">
          {{ t('Organization created (ID {id}).', { id: result.organizationId }) }}
          <template v-if="inviteLink">{{ t('Send this link to the administrator (shown only outside production):') }}</template>
          <template v-else>{{ t('The administrator invitation will be delivered by email or SMS.') }}</template>
        </p>
        <div v-if="inviteLink" class="invite-link-row">
          <a :href="inviteLink" class="invite-link" data-testid="onboard-invite-link">{{ inviteLink }}</a>
        </div>
        <p>
          <RouterLink :to="{ name: 'platform-organizations' }">{{ t('Back to organizations') }}</RouterLink>
        </p>
      </div>

      <div v-else class="card">
        <FormAlert :error="error" />
        <form class="form-grid" novalidate @submit.prevent="save">
          <div class="field">
            <label for="org-code">{{ t('Organization code') }} *</label>
            <input id="org-code" v-model="code" type="text" maxlength="40" placeholder="shiksha-society" />
            <p class="hint">{{ t('Lowercase letters, digits and hyphen. Cannot be changed later.') }}</p>
          </div>
          <div class="field">
            <label for="org-type">{{ t('Type') }} *</label>
            <select id="org-type" v-model="orgType">
              <option value="SOCIETY">{{ t('Society') }}</option>
              <option value="TRUST">{{ t('Trust') }}</option>
              <option value="COMPANY">{{ t('Company') }}</option>
              <option value="INDIVIDUAL">{{ t('Individual') }}</option>
              <option value="GOVERNMENT">{{ t('Government') }}</option>
            </select>
          </div>
          <div class="field">
            <label for="org-legal-name">{{ t('Legal name') }} *</label>
            <input id="org-legal-name" v-model="legalName" type="text" maxlength="200" />
          </div>
          <div class="field">
            <label for="org-display-name">{{ t('Display name') }} *</label>
            <input id="org-display-name" v-model="displayName" type="text" maxlength="200" />
          </div>
          <div class="field">
            <label for="org-plan">{{ t('Plan') }} *</label>
            <select id="org-plan" v-model="planCode">
              <option v-for="plan in plans" :key="plan.code" :value="plan.code">
                {{ plan.name }} — {{ plan.currency }} {{ plan.price }} / {{ t(plan.billing_cycle) }}
              </option>
            </select>
            <p v-if="chosenPlan" class="hint">
              <template v-if="chosenPlan.trial_days > 0">{{ t('Trial of {days} days, then billing.', { days: chosenPlan.trial_days }) }}</template>
              <template v-else>{{ t('Billing starts today.') }}</template>
            </p>
          </div>
          <div class="field">
            <label for="org-registration">{{ t('Registration number') }}</label>
            <input id="org-registration" v-model="registrationNo" type="text" maxlength="100" />
          </div>
          <div class="field">
            <label for="org-admin-email">{{ t('Administrator email') }}</label>
            <input id="org-admin-email" v-model="adminEmail" type="email" maxlength="191" />
          </div>
          <div class="field">
            <label for="org-admin-mobile">{{ t('Administrator mobile') }}</label>
            <input id="org-admin-mobile" v-model="adminMobile" type="tel" maxlength="10" />
            <p class="hint">{{ t('Email or mobile, at least one.') }}</p>
          </div>
          <div class="form-actions field-wide">
            <button type="submit" class="btn btn-primary" :disabled="saving" data-testid="onboard-submit">
              {{ saving ? t('Saving…') : t('Create organization') }}
            </button>
            <RouterLink :to="{ name: 'platform-organizations' }" class="btn btn-secondary">{{ t('Cancel') }}</RouterLink>
          </div>
        </form>
      </div>
    </template>
  </section>
</template>
