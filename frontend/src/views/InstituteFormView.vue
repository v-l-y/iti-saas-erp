<script setup lang="ts">
import { t } from '../i18n';
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { api } from '../api';
import type {
  District,
  InstituteCreateBody,
  InstituteStatus,
  InstituteUpdateBody,
  Ownership,
  State,
} from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const isNew = computed(() => route.name === 'institute-new');
const instituteId = computed(() => {
  const raw = route.params.id;
  const value = Number(Array.isArray(raw) ? raw[0] : raw);
  return Number.isInteger(value) && value > 0 ? value : null;
});

const canManage = computed(() => auth.canOrg('institute.manage'));

interface InstituteForm {
  official_name: string;
  short_name: string;
  mis_code: string;
  ownership: Ownership;
  address_line: string;
  village_city: string;
  block_locality: string;
  state_id: string;
  district_id: string;
  pin_code: string;
  contact_number: string;
  email: string;
  established_year: string;
  affiliation_granted_on: string;
  affiliation_valid_until: string;
  status: InstituteStatus;
}

function emptyForm(): InstituteForm {
  return {
    official_name: '',
    short_name: '',
    mis_code: '',
    ownership: 'GOVT',
    address_line: '',
    village_city: '',
    block_locality: '',
    state_id: '',
    district_id: '',
    pin_code: '',
    contact_number: '',
    email: '',
    established_year: '',
    affiliation_granted_on: '',
    affiliation_valid_until: '',
    status: 'ACTIVE',
  };
}

const form = ref<InstituteForm>(emptyForm());
const states = ref<State[]>([]);
const districts = ref<District[]>([]);
const loading = ref(false);
const loadError = ref<unknown>(null);
const saving = ref(false);
const saveError = ref<unknown>(null);

function nullableText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

async function loadDistricts(stateId: string): Promise<void> {
  if (!stateId) {
    districts.value = [];
    return;
  }
  try {
    districts.value = (await api.listDistricts(Number(stateId))).districts;
  } catch (err) {
    districts.value = [];
    loadError.value = err;
  }
}

async function load(): Promise<void> {
  loadError.value = null;
  if (!auth.activeOrgId || !canManage.value) return;
  loading.value = true;
  try {
    states.value = (await api.listStates()).states;
    if (!isNew.value) {
      if (instituteId.value === null) throw new Error(t('Invalid institute id'));
      const result = await api.getInstitute(auth.activeOrgId, instituteId.value);
      const inst = result.institute;
      form.value = {
        official_name: inst.official_name ?? '',
        short_name: inst.short_name ?? '',
        mis_code: inst.mis_code ?? '',
        ownership: inst.ownership,
        address_line: inst.address_line ?? '',
        village_city: inst.village_city ?? '',
        block_locality: inst.block_locality ?? '',
        state_id: inst.state_id !== null && inst.state_id !== undefined ? String(inst.state_id) : '',
        district_id: inst.district_id !== null && inst.district_id !== undefined ? String(inst.district_id) : '',
        pin_code: inst.pin_code ?? '',
        contact_number: inst.contact_number ?? '',
        email: inst.email ?? '',
        established_year: inst.established_year !== null && inst.established_year !== undefined ? String(inst.established_year) : '',
        affiliation_granted_on: inst.affiliation_granted_on ?? '',
        affiliation_valid_until: inst.affiliation_valid_until ?? '',
        status: inst.status,
      };
      await loadDistricts(form.value.state_id);
    } else {
      form.value = emptyForm();
      districts.value = [];
    }
  } catch (err) {
    loadError.value = err;
  } finally {
    loading.value = false;
  }
}

async function onStateChange(): Promise<void> {
  form.value.district_id = '';
  await loadDistricts(form.value.state_id);
}

async function save(): Promise<void> {
  if (!auth.activeOrgId || !canManage.value) return;
  saveError.value = null;
  saving.value = true;
  try {
    const shared = {
      official_name: form.value.official_name.trim(),
      short_name: nullableText(form.value.short_name),
      ownership: form.value.ownership,
      address_line: form.value.address_line.trim(),
      village_city: form.value.village_city.trim(),
      block_locality: nullableText(form.value.block_locality),
      district_id: form.value.district_id ? Number(form.value.district_id) : 0,
      state_id: form.value.state_id ? Number(form.value.state_id) : 0,
      pin_code: form.value.pin_code.trim(),
      contact_number: nullableText(form.value.contact_number),
      email: nullableText(form.value.email),
      established_year: form.value.established_year === '' ? null : Number(form.value.established_year),
      affiliation_granted_on: nullableText(form.value.affiliation_granted_on),
      affiliation_valid_until: nullableText(form.value.affiliation_valid_until),
    };

    if (isNew.value) {
      const body: InstituteCreateBody = {
        ...shared,
        mis_code: form.value.mis_code.trim(),
      };
      await api.createInstitute(auth.activeOrgId, body);
      await router.push({ name: 'institutes', query: { created: '1' } });
    } else {
      if (instituteId.value === null) throw new Error(t('Invalid institute id'));
      const body: InstituteUpdateBody = {
        ...shared,
        status: form.value.status,
      };
      await api.updateInstitute(auth.activeOrgId, instituteId.value, body);
      await router.push({ name: 'institutes', query: { saved: '1' } });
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
    if (route.name === 'institute-new' || route.name === 'institute-edit') {
      void router.replace({ name: 'institutes' });
    }
  },
);
</script>

<template>
  <section class="page">
    <div class="page-head">
      <div>
        <h1>{{ isNew ? t('Add institute') : t('Edit institute') }}</h1>
      </div>
      <RouterLink :to="{ name: 'institutes' }" class="btn btn-secondary">{{ t('Back to institutes') }}</RouterLink>
    </div>

    <div v-if="!canManage" class="card">
      <p>{{ t('You do not have permission to create or edit institutes.') }}</p>
      <RouterLink :to="{ name: 'institutes' }" class="btn btn-secondary">{{ t('Back to institutes') }}</RouterLink>
    </div>

    <template v-else>
      <FormAlert :error="loadError" />

      <div v-if="!isNew && loading && !form.official_name" class="card">
        <p class="muted">{{ t('Loading institute…') }}</p>
      </div>

      <div v-else class="card">
        <FormAlert :error="saveError" />
        <form class="form-grid" novalidate @submit.prevent="save">
          <div class="field field-wide">
            <label for="inst-official-name">{{ t('Official name *') }}</label>
            <input id="inst-official-name" v-model="form.official_name" type="text" required minlength="3" maxlength="200" />
          </div>
          <div class="field">
            <label for="inst-short-name">{{ t('Short name') }}</label>
            <input id="inst-short-name" v-model="form.short_name" type="text" maxlength="60" />
          </div>
          <div class="field">
            <label for="inst-mis-code">{{ t('MIS code *') }}</label>
            <input
              id="inst-mis-code"
              v-model="form.mis_code"
              type="text"
              required
              maxlength="30"
              placeholder="GR10000032"
              :disabled="!isNew"
              pattern="[A-Z0-9]{6,30}"
            />
            <p class="hint">
              {{ t('6–30 capital letters and digits.') }} <template v-if="!isNew">{{ t('This code cannot be changed.') }}</template>
              <template v-else>{{ t('MIS code cannot be changed after creation.') }}</template>
            </p>
          </div>
          <div class="field">
            <label for="inst-ownership">{{ t('Ownership *') }}</label>
            <select id="inst-ownership" v-model="form.ownership" required>
              <option value="GOVT">{{ t('Government (GOVT)') }}</option>
              <option value="PRIVATE">{{ t('Private (PRIVATE)') }}</option>
            </select>
          </div>
          <div class="field field-wide">
            <label for="inst-address">{{ t('Address *') }}</label>
            <input id="inst-address" v-model="form.address_line" type="text" required minlength="3" maxlength="255" />
          </div>
          <div class="field">
            <label for="inst-village-city">{{ t('Village / city *') }}</label>
            <input id="inst-village-city" v-model="form.village_city" type="text" required minlength="2" maxlength="150" />
          </div>
          <div class="field">
            <label for="inst-block">{{ t('Block / locality') }}</label>
            <input id="inst-block" v-model="form.block_locality" type="text" maxlength="150" />
          </div>
          <div class="field">
            <label for="inst-state">{{ t('State *') }}</label>
            <select id="inst-state" v-model="form.state_id" required @change="onStateChange">
              <option value="">{{ t('Select state') }}</option>
              <option v-for="state in states" :key="state.id" :value="String(state.id)">{{ state.name }}</option>
            </select>
          </div>
          <div class="field">
            <label for="inst-district">{{ t('District *') }}</label>
            <select id="inst-district" v-model="form.district_id" required :disabled="!form.state_id">
              <option value="">{{ form.state_id ? t('Select district') : t('Choose a state first') }}</option>
              <option v-for="district in districts" :key="district.id" :value="String(district.id)">
                {{ district.name }}
              </option>
            </select>
            <p v-if="!form.state_id" class="hint">{{ t('Choose a state before choosing a district.') }}</p>
          </div>
          <div class="field">
            <label for="inst-pin">{{ t('PIN code *') }}</label>
            <input id="inst-pin" v-model="form.pin_code" type="text" inputmode="numeric" required maxlength="6" placeholder="800001" />
            <p class="hint">{{ t('6 digits') }}</p>
          </div>
          <div class="field">
            <label for="inst-contact">{{ t('Contact number') }}</label>
            <input id="inst-contact" v-model="form.contact_number" type="tel" inputmode="numeric" maxlength="10" placeholder="9876543210" />
            <p class="hint">{{ t('10 digits, without +91 or 0') }}</p>
          </div>
          <div class="field">
            <label for="inst-email">{{ t('Email') }}</label>
            <input id="inst-email" v-model="form.email" type="email" maxlength="191" />
          </div>
          <div class="field">
            <label for="inst-established">{{ t('Established year') }}</label>
            <input id="inst-established" v-model="form.established_year" type="number" min="1900" max="2100" step="1" />
          </div>
          <div class="field">
            <label for="inst-aff-from">{{ t('Affiliation granted on') }}</label>
            <input id="inst-aff-from" v-model="form.affiliation_granted_on" type="date" />
          </div>
          <div class="field">
            <label for="inst-aff-until">{{ t('Affiliation valid until') }}</label>
            <input id="inst-aff-until" v-model="form.affiliation_valid_until" type="date" />
          </div>
          <div v-if="!isNew" class="field">
            <label for="inst-status">{{ t('Status') }}</label>
            <select id="inst-status" v-model="form.status">
              <option value="ACTIVE">{{ t('ACTIVE') }}</option>
              <option value="INACTIVE">{{ t('INACTIVE') }}</option>
            </select>
          </div>
          <div class="form-actions field-wide">
            <button type="submit" class="btn btn-primary" :disabled="saving">
              {{ saving ? t('Saving…') : isNew ? t('Create institute') : t('Save changes') }}
            </button>
            <RouterLink :to="{ name: 'institutes' }" class="btn btn-secondary">{{ t('Cancel') }}</RouterLink>
          </div>
        </form>
      </div>
    </template>
  </section>
</template>
