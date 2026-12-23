<script setup lang="ts">
import { t } from '../i18n';
import { computed, onMounted, ref, watch } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Select from 'primevue/select';
import Tag from 'primevue/tag';
import { api } from '../api';
import type {
  District,
  InvoiceRow,
  OrganizationUsage,
  Organization,
  OrgType,
  OrgUpdateBody,
  State,
  Subscription,
} from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import InvoiceTable from '../components/InvoiceTable.vue';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();

const ORG_TYPES: OrgType[] = ['SOCIETY', 'TRUST', 'COMPANY', 'INDIVIDUAL', 'GOVERNMENT'];

interface OrgForm {
  legal_name: string;
  display_name: string;
  org_type: OrgType;
  registration_no: string;
  pan: string;
  gstin: string;
  address_line: string;
  state_id: string;
  district_id: string;
  pin_code: string;
  contact_name: string;
  contact_mobile: string;
  contact_email: string;
}

function emptyForm(): OrgForm {
  return {
    legal_name: '',
    display_name: '',
    org_type: 'SOCIETY',
    registration_no: '',
    pan: '',
    gstin: '',
    address_line: '',
    state_id: '',
    district_id: '',
    pin_code: '',
    contact_name: '',
    contact_mobile: '',
    contact_email: '',
  };
}

const organization = ref<Organization | null>(null);
const subscription = ref<Subscription | null>(null);
const invoices = ref<InvoiceRow[]>([]);
const usage = ref<OrganizationUsage | null>(null);
const states = ref<State[]>([]);
const displayDistricts = ref<District[]>([]);
const formDistricts = ref<District[]>([]);

const loading = ref(false);
const loadError = ref<unknown>(null);
const editing = ref(false);
const saving = ref(false);
const saveError = ref<unknown>(null);
const success = ref('');
const form = ref<OrgForm>(emptyForm());

const canView = computed(() => auth.canOrg('org.view'));
const canEdit = computed(() => auth.canOrg('org.manage'));

const orgTypeOptions = computed(() => ORG_TYPES.map((type) => ({ value: type, label: type })));
const stateOptions = computed(() => [
  { value: '', label: t('Select state') },
  ...states.value.map((state) => ({ value: String(state.id), label: state.name })),
]);
const districtOptions = computed(() => [
  { value: '', label: form.value.state_id ? t('Select district') : t('Choose a state first') },
  ...formDistricts.value.map((district) => ({ value: String(district.id), label: district.name })),
]);

function stateName(id: number | null): string {
  if (id === null) return '—';
  return states.value.find((s) => s.id === id)?.name ?? `#${id}`;
}

function districtName(id: number | null): string {
  if (id === null) return '—';
  return displayDistricts.value.find((d) => d.id === id)?.name ?? `#${id}`;
}

function text(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
}

function used(count: number, limit: number | null): string {
  return limit === null ? t('{count} (no limit)', { count }) : t('{count} of {limit}', { count, limit });
}

function nullableText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

async function loadFormDistricts(stateId: string): Promise<void> {
  if (!stateId) {
    formDistricts.value = [];
    return;
  }
  try {
    formDistricts.value = (await api.listDistricts(Number(stateId))).districts;
  } catch {
    formDistricts.value = [];
  }
}

async function load(): Promise<void> {
  loadError.value = null;
  if (!auth.activeOrgId || !canView.value) {
    organization.value = null;
    subscription.value = null;
    return;
  }
  loading.value = true;
  try {
    const result = await api.getOrganization(auth.activeOrgId);
    organization.value = result.organization;
    subscription.value = result.subscription;
    [invoices.value, usage.value] = await Promise.all([api.organizationInvoices(auth.activeOrgId).then((r) => r.invoices), api.organizationUsage(auth.activeOrgId)]);
    states.value = (await api.listStates()).states;
    displayDistricts.value = result.organization.state_id
      ? (await api.listDistricts(result.organization.state_id)).districts
      : [];
  } catch (err) {
    loadError.value = err;
  } finally {
    loading.value = false;
  }
}

function startEdit(): void {
  if (!organization.value) return;
  const org = organization.value;
  form.value = {
    legal_name: org.legal_name ?? '',
    display_name: org.display_name ?? '',
    org_type: org.org_type,
    registration_no: org.registration_no ?? '',
    pan: org.pan ?? '',
    gstin: org.gstin ?? '',
    address_line: org.address_line ?? '',
    state_id: org.state_id !== null ? String(org.state_id) : '',
    district_id: org.district_id !== null ? String(org.district_id) : '',
    pin_code: org.pin_code ?? '',
    contact_name: org.contact_name ?? '',
    contact_mobile: org.contact_mobile ?? '',
    contact_email: org.contact_email ?? '',
  };
  saveError.value = null;
  success.value = '';
  editing.value = true;
  void loadFormDistricts(form.value.state_id);
}

function cancelEdit(): void {
  editing.value = false;
  saveError.value = null;
}

async function onStateChange(value: string | null): Promise<void> {
  form.value.state_id = value ?? '';
  form.value.district_id = '';
  await loadFormDistricts(form.value.state_id);
}

async function save(): Promise<void> {
  if (!auth.activeOrgId) return;
  saveError.value = null;
  saving.value = true;
  try {
    const body: OrgUpdateBody = {
      legal_name: form.value.legal_name.trim(),
      display_name: form.value.display_name.trim(),
      org_type: form.value.org_type,
      registration_no: nullableText(form.value.registration_no),
      pan: nullableText(form.value.pan),
      gstin: nullableText(form.value.gstin),
      address_line: nullableText(form.value.address_line),
      state_id: form.value.state_id ? Number(form.value.state_id) : null,
      district_id: form.value.district_id ? Number(form.value.district_id) : null,
      pin_code: nullableText(form.value.pin_code),
      contact_name: nullableText(form.value.contact_name),
      contact_mobile: nullableText(form.value.contact_mobile),
      contact_email: nullableText(form.value.contact_email),
    };
    await api.updateOrganization(auth.activeOrgId, body);
    editing.value = false;
    success.value = t('Organization profile saved.');
    await load();
    try {
      await auth.restore();
    } catch {
      // Session problems are handled by the router/client.
    }
  } catch (err) {
    saveError.value = err;
  } finally {
    saving.value = false;
  }
}

onMounted(() => {
  void load();
});

watch(
  () => auth.activeOrgId,
  () => {
    editing.value = false;
    success.value = '';
    void load();
  },
);
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <h1 class="m-0">{{ t('Organization profile') }}</h1>
      <Button v-if="canEdit && organization && !editing" :label="t('Edit profile')" @click="startEdit" />
    </div>

    <Card v-if="!canView">
      <template #content>
        <p class="m-0">{{ t('You do not have access to the organization profile with your current role.') }}</p>
      </template>
    </Card>

    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
      <FormAlert :error="loadError" />

      <Card v-if="loading && !organization">
        <template #content>
          <p class="m-0">{{ t('Loading organization…') }}</p>
        </template>
      </Card>

      <template v-else-if="organization">
        <Card v-if="editing">
          <template #title>{{ t('Edit organization profile') }}</template>
          <template #content>
            <div class="flex flex-column gap-3">
              <FormAlert :error="saveError" />
              <form class="grid formgrid" novalidate @submit.prevent="save">
                <div class="field col-12 md:col-6">
                  <label for="org-legal-name">{{ t('Legal name *') }}</label>
                  <InputText id="org-legal-name" v-model="form.legal_name" type="text" required maxlength="200" fluid />
                </div>
                <div class="field col-12 md:col-6">
                  <label for="org-display-name">{{ t('Display name *') }}</label>
                  <InputText id="org-display-name" v-model="form.display_name" type="text" required maxlength="200" fluid />
                </div>
                <div class="field col-12 md:col-6">
                  <label for="org-type">{{ t('Organization type *') }}</label>
                  <Select v-model="form.org_type" input-id="org-type" :options="orgTypeOptions" option-label="label" option-value="value" />
                </div>
                <div class="field col-12 md:col-6">
                  <label for="org-registration">{{ t('Registration number') }}</label>
                  <InputText id="org-registration" v-model="form.registration_no" type="text" maxlength="100" fluid />
                </div>
                <div class="field col-12 md:col-6">
                  <label for="org-pan">{{ t('PAN') }}</label>
                  <InputText id="org-pan" v-model="form.pan" type="text" maxlength="10" placeholder="ABCDE1234F" fluid />
                  <small>{{ t('5 letters, 4 digits, 1 letter (e.g. ABCDE1234F)') }}</small>
                </div>
                <div class="field col-12 md:col-6">
                  <label for="org-gstin">{{ t('GSTIN') }}</label>
                  <InputText id="org-gstin" v-model="form.gstin" type="text" maxlength="15" placeholder="10ABCDE1234F1Z5" fluid />
                  <small>{{ t('15 characters, if registered') }}</small>
                </div>
                <div class="field col-12">
                  <label for="org-address">{{ t('Address') }}</label>
                  <InputText id="org-address" v-model="form.address_line" type="text" maxlength="255" fluid />
                </div>
                <div class="field col-12 md:col-6">
                  <label for="org-state">{{ t('State') }}</label>
                  <Select
                    :model-value="form.state_id"
                    input-id="org-state"
                    :options="stateOptions" :placeholder="stateOptions[0]?.label"
                    option-label="label"
                    option-value="value"
                    @update:model-value="onStateChange"
                  />
                </div>
                <div class="field col-12 md:col-6">
                  <label for="org-district">{{ t('District') }}</label>
                  <Select
                    v-model="form.district_id"
                    input-id="org-district"
                    :options="districtOptions" :placeholder="districtOptions[0]?.label"
                    option-label="label"
                    option-value="value"
                    :disabled="!form.state_id"
                  />
                  <small v-if="!form.state_id">{{ t('Choose a state before choosing a district.') }}</small>
                </div>
                <div class="field col-12 md:col-6">
                  <label for="org-pin">{{ t('PIN code') }}</label>
                  <InputText id="org-pin" v-model="form.pin_code" type="text" inputmode="numeric" maxlength="6" placeholder="800001" fluid />
                  <small>{{ t('6 digits') }}</small>
                </div>
                <div class="field col-12 md:col-6">
                  <label for="org-contact-name">{{ t('Contact name') }}</label>
                  <InputText id="org-contact-name" v-model="form.contact_name" type="text" maxlength="150" fluid />
                </div>
                <div class="field col-12 md:col-6">
                  <label for="org-contact-mobile">{{ t('Contact mobile') }}</label>
                  <InputText id="org-contact-mobile" v-model="form.contact_mobile" type="tel" inputmode="numeric" maxlength="10" placeholder="9876543210" fluid />
                  <small>{{ t('10 digits, without +91 or 0') }}</small>
                </div>
                <div class="field col-12 md:col-6">
                  <label for="org-contact-email">{{ t('Contact email') }}</label>
                  <InputText id="org-contact-email" v-model="form.contact_email" type="email" maxlength="191" fluid />
                </div>
                <div class="col-12 flex flex-wrap gap-2">
                  <Button type="submit" :label="saving ? t('Saving…') : t('Save changes')" :disabled="saving" />
                  <Button type="button" severity="secondary" :label="t('Cancel')" :disabled="saving" @click="cancelEdit" />
                </div>
              </form>
            </div>
          </template>
        </Card>

        <Card v-else>
          <template #content>
            <div class="flex flex-column gap-3">
              <div class="flex flex-wrap align-items-center justify-content-between gap-2">
                <h2 class="m-0">{{ organization.display_name }}</h2>
                <Tag
                  :value="t(organization.status)"
                  :severity="organization.status === 'ACTIVE' ? 'success' : organization.status === 'SUSPENDED' ? 'warn' : 'secondary'"
                />
              </div>
              <Message v-if="organization.suspended_reason" severity="warn" :closable="false">
                {{ t('Reason: {reason}', { reason: organization.suspended_reason ?? '' }) }}
              </Message>
              <dl class="grid m-0">
                <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('Legal name') }}</dt><dd class="m-0">{{ text(organization.legal_name) }}</dd></div>
                <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('Display name') }}</dt><dd class="m-0">{{ text(organization.display_name) }}</dd></div>
                <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('Code') }}</dt><dd class="m-0">{{ text(organization.code) }}</dd></div>
                <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('Type') }}</dt><dd class="m-0">{{ text(organization.org_type) }}</dd></div>
                <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('Registration no.') }}</dt><dd class="m-0">{{ text(organization.registration_no) }}</dd></div>
                <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('PAN') }}</dt><dd class="m-0">{{ text(organization.pan) }}</dd></div>
                <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('GSTIN') }}</dt><dd class="m-0">{{ text(organization.gstin) }}</dd></div>
                <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('Address') }}</dt><dd class="m-0">{{ text(organization.address_line) }}</dd></div>
                <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('State') }}</dt><dd class="m-0">{{ stateName(organization.state_id) }}</dd></div>
                <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('District') }}</dt><dd class="m-0">{{ districtName(organization.district_id) }}</dd></div>
                <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('PIN code') }}</dt><dd class="m-0">{{ text(organization.pin_code) }}</dd></div>
                <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('Contact name') }}</dt><dd class="m-0">{{ text(organization.contact_name) }}</dd></div>
                <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('Contact mobile') }}</dt><dd class="m-0">{{ text(organization.contact_mobile) }}</dd></div>
                <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('Contact email') }}</dt><dd class="m-0">{{ text(organization.contact_email) }}</dd></div>
              </dl>
            </div>
          </template>
        </Card>

        <Card>
          <template #title>{{ t('Subscription') }}</template>
          <template #content>
            <dl v-if="subscription" class="grid m-0">
              <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('Plan') }}</dt><dd class="m-0">{{ subscription.plan_name }} ({{ subscription.plan_code }})</dd></div>
              <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('Status') }}</dt><dd class="m-0">{{ t(subscription.status) }}</dd></div>
              <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('Billing cycle') }}</dt><dd class="m-0">{{ subscription.billing_cycle }}</dd></div>
              <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('Max institutes') }}</dt><dd class="m-0">{{ text(subscription.max_institutes) }}</dd></div>
              <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('Max students') }}</dt><dd class="m-0">{{ text(subscription.max_students) }}</dd></div>
              <div class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('Current period') }}</dt><dd class="m-0">{{ t('{from} to {to}', { from: subscription.current_period_start ?? '', to: subscription.current_period_end ?? '' }) }}</dd></div>
              <div v-if="subscription.trial_ends_at" class="col-12 md:col-4"><dt class="text-sm font-semibold">{{ t('Trial ends') }}</dt><dd class="m-0">{{ subscription.trial_ends_at }}</dd></div>
            </dl>
            <p v-else class="m-0">{{ t('No live subscription for this organization.') }}</p>
          </template>
        </Card>

        <Card v-if="usage" data-testid="usage">
          <template #title>{{ t('Usage') }}</template>
          <template #content>
            <dl class="grid m-0">
              <div class="col-12 md:col-3"><dt class="text-sm font-semibold">{{ t('Institutes') }}</dt><dd class="m-0">{{ used(usage.usage.institutes, usage.limits.institutes) }}</dd></div>
              <div class="col-12 md:col-3"><dt class="text-sm font-semibold">{{ t('Trainees under training') }}</dt><dd class="m-0">{{ used(usage.usage.active_students, usage.limits.active_students) }}</dd></div>
              <div class="col-12 md:col-3"><dt class="text-sm font-semibold">{{ t('Staff logins') }}</dt><dd class="m-0">{{ used(usage.usage.users, usage.limits.users) }}</dd></div>
              <div class="col-12 md:col-3"><dt class="text-sm font-semibold">{{ t('Stored files') }}</dt><dd class="m-0">{{ usage.usage.storage_mb }} MB</dd></div>
            </dl>
          </template>
        </Card>

        <Card>
          <template #title>{{ t('Invoices') }}</template>
          <template #content>
            <InvoiceTable :invoices="invoices" route-name="organization-invoice" />
          </template>
        </Card>
      </template>
    </template>
  </section>
</template>
