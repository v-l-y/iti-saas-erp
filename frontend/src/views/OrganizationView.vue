<script setup lang="ts">
import { t } from '../i18n';
import { computed, onMounted, ref, watch } from 'vue';
import { api } from '../api';
import type {
  District,
  Organization,
  OrgType,
  OrgUpdateBody,
  State,
  Subscription,
} from '../api/types';
import FormAlert from '../components/FormAlert.vue';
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

async function onStateChange(): Promise<void> {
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
  <section class="page">
    <div class="page-head">
      <div>
        <h1>{{ t('Organization profile') }}</h1>
      </div>
      <button v-if="canEdit && organization && !editing" type="button" class="btn btn-primary" @click="startEdit">
        {{ t('Edit profile') }}
      </button>
    </div>

    <div v-if="!canView" class="card">
      <p>{{ t('You do not have access to the organization profile with your current role.') }}</p>
    </div>

    <template v-else>
      <div v-if="success" class="alert alert-success" role="status">{{ success }}</div>
      <FormAlert :error="loadError" />

      <div v-if="loading && !organization" class="card">
        <p class="muted">{{ t('Loading organization…') }}</p>
      </div>

      <template v-else-if="organization">
        <div v-if="editing" class="card">
          <h2>{{ t('Edit organization profile') }}</h2>
          <FormAlert :error="saveError" />
          <form class="form-grid" novalidate @submit.prevent="save">
            <div class="field">
              <label for="org-legal-name">{{ t('Legal name *') }}</label>
              <input id="org-legal-name" v-model="form.legal_name" type="text" required maxlength="200" />
            </div>
            <div class="field">
              <label for="org-display-name">{{ t('Display name *') }}</label>
              <input id="org-display-name" v-model="form.display_name" type="text" required maxlength="200" />
            </div>
            <div class="field">
              <label for="org-type">{{ t('Organization type *') }}</label>
              <select id="org-type" v-model="form.org_type" required>
                <option v-for="type in ORG_TYPES" :key="type" :value="type">{{ type }}</option>
              </select>
            </div>
            <div class="field">
              <label for="org-registration">{{ t('Registration number') }}</label>
              <input id="org-registration" v-model="form.registration_no" type="text" maxlength="100" />
            </div>
            <div class="field">
              <label for="org-pan">{{ t('PAN') }}</label>
              <input id="org-pan" v-model="form.pan" type="text" maxlength="10" placeholder="ABCDE1234F" />
              <p class="hint">{{ t('5 letters, 4 digits, 1 letter (e.g. ABCDE1234F)') }}</p>
            </div>
            <div class="field">
              <label for="org-gstin">{{ t('GSTIN') }}</label>
              <input id="org-gstin" v-model="form.gstin" type="text" maxlength="15" placeholder="10ABCDE1234F1Z5" />
              <p class="hint">{{ t('15 characters, if registered') }}</p>
            </div>
            <div class="field field-wide">
              <label for="org-address">{{ t('Address') }}</label>
              <input id="org-address" v-model="form.address_line" type="text" maxlength="255" />
            </div>
            <div class="field">
              <label for="org-state">{{ t('State') }}</label>
              <select id="org-state" v-model="form.state_id" @change="onStateChange">
                <option value="">{{ t('Select state') }}</option>
                <option v-for="state in states" :key="state.id" :value="String(state.id)">
                  {{ state.name }}
                </option>
              </select>
            </div>
            <div class="field">
              <label for="org-district">{{ t('District') }}</label>
              <select id="org-district" v-model="form.district_id" :disabled="!form.state_id">
                <option value="">{{ form.state_id ? t('Select district') : t('Choose a state first') }}</option>
                <option v-for="district in formDistricts" :key="district.id" :value="String(district.id)">
                  {{ district.name }}
                </option>
              </select>
              <p v-if="!form.state_id" class="hint">{{ t('Choose a state before choosing a district.') }}</p>
            </div>
            <div class="field">
              <label for="org-pin">{{ t('PIN code') }}</label>
              <input id="org-pin" v-model="form.pin_code" type="text" inputmode="numeric" maxlength="6" placeholder="800001" />
              <p class="hint">{{ t('6 digits') }}</p>
            </div>
            <div class="field">
              <label for="org-contact-name">{{ t('Contact name') }}</label>
              <input id="org-contact-name" v-model="form.contact_name" type="text" maxlength="150" />
            </div>
            <div class="field">
              <label for="org-contact-mobile">{{ t('Contact mobile') }}</label>
              <input id="org-contact-mobile" v-model="form.contact_mobile" type="tel" inputmode="numeric" maxlength="10" placeholder="9876543210" />
              <p class="hint">{{ t('10 digits, without +91 or 0') }}</p>
            </div>
            <div class="field">
              <label for="org-contact-email">{{ t('Contact email') }}</label>
              <input id="org-contact-email" v-model="form.contact_email" type="email" maxlength="191" />
            </div>
            <div class="form-actions field-wide">
              <button type="submit" class="btn btn-primary" :disabled="saving">
                {{ saving ? t('Saving…') : t('Save changes') }}
              </button>
              <button type="button" class="btn btn-secondary" :disabled="saving" @click="cancelEdit">{{ t('Cancel') }}</button>
            </div>
          </form>
        </div>

        <div v-else class="card">
          <div class="section-head">
            <h2>{{ organization.display_name }}</h2>
            <span class="badge" :class="`badge-${organization.status.toLowerCase()}`">{{ t(organization.status) }}</span>
          </div>
          <p v-if="organization.suspended_reason" class="alert alert-warning">
            {{ t('Reason: {reason}', { reason: organization.suspended_reason ?? '' }) }}
          </p>
          <dl class="detail-grid">
            <div><dt>{{ t('Legal name') }}</dt><dd>{{ text(organization.legal_name) }}</dd></div>
            <div><dt>{{ t('Display name') }}</dt><dd>{{ text(organization.display_name) }}</dd></div>
            <div><dt>{{ t('Code') }}</dt><dd>{{ text(organization.code) }}</dd></div>
            <div><dt>{{ t('Type') }}</dt><dd>{{ text(organization.org_type) }}</dd></div>
            <div><dt>{{ t('Registration no.') }}</dt><dd>{{ text(organization.registration_no) }}</dd></div>
            <div><dt>{{ t('PAN') }}</dt><dd>{{ text(organization.pan) }}</dd></div>
            <div><dt>{{ t('GSTIN') }}</dt><dd>{{ text(organization.gstin) }}</dd></div>
            <div><dt>{{ t('Address') }}</dt><dd>{{ text(organization.address_line) }}</dd></div>
            <div><dt>{{ t('State') }}</dt><dd>{{ stateName(organization.state_id) }}</dd></div>
            <div><dt>{{ t('District') }}</dt><dd>{{ districtName(organization.district_id) }}</dd></div>
            <div><dt>{{ t('PIN code') }}</dt><dd>{{ text(organization.pin_code) }}</dd></div>
            <div><dt>{{ t('Contact name') }}</dt><dd>{{ text(organization.contact_name) }}</dd></div>
            <div><dt>{{ t('Contact mobile') }}</dt><dd>{{ text(organization.contact_mobile) }}</dd></div>
            <div><dt>{{ t('Contact email') }}</dt><dd>{{ text(organization.contact_email) }}</dd></div>
          </dl>
        </div>

        <div class="card">
          <h2>{{ t('Subscription') }}</h2>
          <dl v-if="subscription" class="detail-grid">
            <div><dt>{{ t('Plan') }}</dt><dd>{{ subscription.plan_name }} ({{ subscription.plan_code }})</dd></div>
            <div><dt>{{ t('Status') }}</dt><dd>{{ t(subscription.status) }}</dd></div>
            <div><dt>{{ t('Billing cycle') }}</dt><dd>{{ subscription.billing_cycle }}</dd></div>
            <div><dt>{{ t('Max institutes') }}</dt><dd>{{ text(subscription.max_institutes) }}</dd></div>
            <div><dt>{{ t('Max students') }}</dt><dd>{{ text(subscription.max_students) }}</dd></div>
            <div><dt>{{ t('Current period') }}</dt><dd>{{ t('{from} to {to}', { from: subscription.current_period_start ?? '', to: subscription.current_period_end ?? '' }) }}</dd></div>
            <div v-if="subscription.trial_ends_at"><dt>{{ t('Trial ends') }}</dt><dd>{{ subscription.trial_ends_at }}</dd></div>
          </dl>
          <p v-else class="muted">{{ t('No live subscription for this organization.') }}</p>
        </div>
      </template>
    </template>
  </section>
</template>
