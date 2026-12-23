<script setup lang="ts">
import { t } from '../i18n';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Button from 'primevue/button';
import Card from 'primevue/card';
import FileUpload from 'primevue/fileupload';
import InputText from 'primevue/inputtext';
import Select from 'primevue/select';
import { api } from '../api';
import { API_BASE_URL } from '../api/client';
import { readAsBase64 } from '../api/upload';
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
const logoUrl = ref<string | null>(null);
const logoError = ref<unknown>(null);
const logoWorking = ref(false);

const ownershipOptions = computed(() => [
  { value: 'GOVT', label: t('Government (GOVT)') },
  { value: 'PRIVATE', label: t('Private (PRIVATE)') },
]);
const stateOptions = computed(() => [
  { value: '', label: t('Select state') },
  ...states.value.map((state) => ({ value: String(state.id), label: state.name })),
]);
const districtOptions = computed(() => [
  { value: '', label: form.value.state_id ? t('Select district') : t('Choose a state first') },
  ...districts.value.map((district) => ({ value: String(district.id), label: district.name })),
]);
const statusOptions = computed(() => [
  { value: 'ACTIVE', label: t('ACTIVE') },
  { value: 'INACTIVE', label: t('INACTIVE') },
]);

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
      logoUrl.value = result.logo_url;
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

async function onStateChange(value: string | null): Promise<void> {
  form.value.state_id = value ?? '';
  form.value.district_id = '';
  await loadDistricts(form.value.state_id);
}

/** The logo is saved at once: it is not part of the form. */
async function changeLogo(change: (orgId: number, instId: number) => Promise<unknown>): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  logoError.value = null;
  logoWorking.value = true;
  try {
    await change(auth.activeOrgId, instituteId.value);
    logoUrl.value = (await api.getInstitute(auth.activeOrgId, instituteId.value)).logo_url;
  } catch (err) {
    logoError.value = err;
  } finally {
    logoWorking.value = false;
  }
}
const uploadLogo = ({ files }: { files: File[] }) => changeLogo(async (orgId, instId) => {
  const file = files[0];
  if (file) await api.saveInstituteLogo(orgId, instId, { original_name: file.name, content_base64: await readAsBase64(file) });
});
const removeLogo = () => changeLogo((orgId, instId) => api.removeInstituteLogo(orgId, instId));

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
      await auth.loadInstitutes();
      await router.push({ name: 'institutes', query: { created: '1' } });
    } else {
      if (instituteId.value === null) throw new Error(t('Invalid institute id'));
      const body: InstituteUpdateBody = {
        ...shared,
        status: form.value.status,
      };
      await api.updateInstitute(auth.activeOrgId, instituteId.value, body);
      await auth.loadInstitutes();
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
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ isNew ? t('Add institute') : t('Edit institute') }}</h1>
      </div>
      <Button as="router-link" :to="{ name: 'institutes' }" severity="secondary" :label="t('Back to institutes')" />
    </div>

    <Card v-if="!canManage">
      <template #content>
        <div class="flex flex-column gap-3 align-items-start">
          <p class="m-0">{{ t('You do not have permission to create or edit institutes.') }}</p>
          <Button as="router-link" :to="{ name: 'institutes' }" severity="secondary" :label="t('Back to institutes')" />
        </div>
      </template>
    </Card>

    <template v-else>
      <FormAlert :error="loadError" />

      <Card v-if="!isNew && loading && !form.official_name">
        <template #content>
          <p class="m-0">{{ t('Loading institute…') }}</p>
        </template>
      </Card>

      <Card v-else>
        <template #content>
          <div class="flex flex-column gap-3">
            <FormAlert :error="saveError" />
            <form class="grid formgrid" novalidate @submit.prevent="save">
              <div class="field col-12">
                <label for="inst-official-name">{{ t('Official name *') }}</label>
                <InputText id="inst-official-name" v-model="form.official_name" type="text" required minlength="3" maxlength="200" fluid />
              </div>
              <div class="field col-12 md:col-6">
                <label for="inst-short-name">{{ t('Short name') }}</label>
                <InputText id="inst-short-name" v-model="form.short_name" type="text" maxlength="60" fluid />
              </div>
              <div class="field col-12 md:col-6">
                <label for="inst-mis-code">{{ t('MIS code *') }}</label>
                <InputText
                  id="inst-mis-code"
                  v-model="form.mis_code"
                  type="text"
                  required
                  maxlength="30"
                  placeholder="GR10000032"
                  :disabled="!isNew"
                  pattern="[A-Z0-9]{6,30}"
                  fluid
                />
                <small>
                  {{ t('6–30 capital letters and digits.') }} <template v-if="!isNew">{{ t('This code cannot be changed.') }}</template>
                  <template v-else>{{ t('MIS code cannot be changed after creation.') }}</template>
                </small>
              </div>
              <div class="field col-12 md:col-6">
                <label for="inst-ownership">{{ t('Ownership *') }}</label>
                <Select v-model="form.ownership" input-id="inst-ownership" :options="ownershipOptions" option-label="label" option-value="value" />
              </div>
              <div class="field col-12">
                <label for="inst-address">{{ t('Address *') }}</label>
                <InputText id="inst-address" v-model="form.address_line" type="text" required minlength="3" maxlength="255" fluid />
              </div>
              <div class="field col-12 md:col-6">
                <label for="inst-village-city">{{ t('Village / city *') }}</label>
                <InputText id="inst-village-city" v-model="form.village_city" type="text" required minlength="2" maxlength="150" fluid />
              </div>
              <div class="field col-12 md:col-6">
                <label for="inst-block">{{ t('Block / locality') }}</label>
                <InputText id="inst-block" v-model="form.block_locality" type="text" maxlength="150" fluid />
              </div>
              <div class="field col-12 md:col-6">
                <label for="inst-state">{{ t('State *') }}</label>
                <Select
                  :model-value="form.state_id"
                  input-id="inst-state"
                  data-testid="inst-state"
                  :options="stateOptions" :placeholder="stateOptions[0]?.label"
                  option-label="label"
                  option-value="value"
                  @update:model-value="onStateChange"
                />
              </div>
              <div class="field col-12 md:col-6">
                <label for="inst-district">{{ t('District *') }}</label>
                <Select
                  v-model="form.district_id"
                  input-id="inst-district"
                  data-testid="inst-district"
                  :options="districtOptions" :placeholder="districtOptions[0]?.label"
                  option-label="label"
                  option-value="value"
                  :disabled="!form.state_id"
                />
                <small v-if="!form.state_id">{{ t('Choose a state before choosing a district.') }}</small>
              </div>
              <div class="field col-12 md:col-6">
                <label for="inst-pin">{{ t('PIN code *') }}</label>
                <InputText id="inst-pin" v-model="form.pin_code" type="text" inputmode="numeric" required maxlength="6" placeholder="800001" fluid />
                <small>{{ t('6 digits') }}</small>
              </div>
              <div class="field col-12 md:col-6">
                <label for="inst-contact">{{ t('Contact number') }}</label>
                <InputText id="inst-contact" v-model="form.contact_number" type="tel" inputmode="numeric" maxlength="10" placeholder="9876543210" fluid />
                <small>{{ t('10 digits, without +91 or 0') }}</small>
              </div>
              <div class="field col-12 md:col-6">
                <label for="inst-email">{{ t('Email') }}</label>
                <InputText id="inst-email" v-model="form.email" type="email" maxlength="191" fluid />
              </div>
              <div class="field col-12 md:col-6">
                <label for="inst-established">{{ t('Established year') }}</label>
                <InputText id="inst-established" v-model="form.established_year" type="number" min="1900" max="2100" step="1" fluid />
              </div>
              <div class="field col-12 md:col-6">
                <label for="inst-aff-from">{{ t('Affiliation granted on') }}</label>
                <InputText id="inst-aff-from" v-model="form.affiliation_granted_on" type="date" fluid />
              </div>
              <div class="field col-12 md:col-6">
                <label for="inst-aff-until">{{ t('Affiliation valid until') }}</label>
                <InputText id="inst-aff-until" v-model="form.affiliation_valid_until" type="date" fluid />
              </div>
              <div v-if="!isNew" class="field col-12 md:col-6">
                <label for="inst-status">{{ t('Status') }}</label>
                <Select v-model="form.status" input-id="inst-status" :options="statusOptions" option-label="label" option-value="value" />
                <small>{{ t('An inactive institute takes no new batches or admissions. Its trainees can finish, leave or be transferred.') }}</small>
              </div>
              <div class="col-12 flex flex-wrap gap-2">
                <Button
                  type="submit"
                  :label="saving ? t('Saving…') : isNew ? t('Create institute') : t('Save changes')"
                  :disabled="saving"
                />
                <Button as="router-link" :to="{ name: 'institutes' }" severity="secondary" :label="t('Cancel')" />
              </div>
            </form>
          </div>
        </template>
      </Card>

      <Card v-if="!isNew && form.official_name" data-testid="institute-logo">
        <template #title>{{ t('Logo') }}</template>
        <template #content>
          <div class="flex flex-column gap-3 align-items-start">
            <FormAlert :error="logoError" />
            <img v-if="logoUrl" :src="`${API_BASE_URL}${logoUrl}`" :alt="t('Logo of the institute')" class="institute-logo" />
            <p class="m-0">{{ t('Printed at the head of fee receipts. JPEG, PNG or WEBP.') }}</p>
            <div class="flex flex-wrap gap-2">
              <FileUpload :key="logoUrl ?? 'none'" mode="basic" :auto="false" :show-upload-button="false" :choose-label="logoUrl ? t('Change logo') : t('Choose logo')" :disabled="logoWorking" accept="image/png,image/jpeg,image/webp" @select="uploadLogo" />
              <Button v-if="logoUrl" severity="danger" variant="outlined" :label="t('Remove')" :disabled="logoWorking" @click="removeLogo" />
            </div>
          </div>
        </template>
      </Card>
    </template>
  </section>
</template>

<style scoped>
.institute-logo {
  max-width: 12rem;
  max-height: 6rem;
}
</style>
