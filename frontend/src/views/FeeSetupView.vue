<script setup lang="ts">
import { vReveal } from '../reveal';
import { t } from '../i18n';
import { computed, onMounted, ref, watch } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Checkbox from 'primevue/checkbox';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Select from 'primevue/select';
import Tag from 'primevue/tag';
import { api } from '../api';
import type { FeeHead, FeeHeadBody, FeeHeadUpdateBody, FeeStructure, FeeStructureBody, NormativeFeeCap, ReservationCategory, Trade } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import { useAuthStore } from '../stores/auth';
import { formatDate } from '../format';

const auth = useAuthStore();

const instituteId = computed(() => auth.activeInstituteId);
const scopeKey = computed(() => (instituteId.value === null ? 'org' : `inst-${instituteId.value}`));
const canView = computed(() =>
  instituteId.value === null ? auth.canOrg('fees.view') : auth.canInInstitute('fees.view', instituteId.value),
);
const canManageStructures = computed(() =>
  instituteId.value === null ? auth.canOrg('fees.manage') : auth.canInInstitute('fees.manage', instituteId.value),
);
const canManageHeads = computed(() => auth.canOrg('fees.manage'));
/** An organization template can be changed only with organization-wide fee permission. */
function canChangeTemplate(structure: FeeStructure): boolean {
  return structure.institute_id === null ? auth.canOrg('fees.manage') : canManageStructures.value;
}

const error = ref<unknown>(null);
const success = ref('');

// —— Fee heads ——
const feeHeads = ref<FeeHead[]>([]);
const headsLoading = ref(false);
const headError = ref<unknown>(null);
const headFormError = ref<unknown>(null);
const headSaving = ref(false);
const headCode = ref('');
const headName = ref('');
const headRefundable = ref(false);
const headSort = ref('');
const headEditingId = ref<number | null>(null);

// —— Normative fee caps (read-only reference) ——
const normativeFees = ref<NormativeFeeCap[]>([]);
const normativeLoading = ref(false);
const normativeError = ref<unknown>(null);

// —— Fee structures ——
const structures = ref<FeeStructure[]>([]);
const trades = ref<Trade[]>([]);
const categories = ref<ReservationCategory[]>([]);
const structuresLoading = ref(false);
const structureError = ref<unknown>(null);
const showForm = ref(false);
const editingId = ref<number | null>(null);
const formError = ref<unknown>(null);
const saving = ref(false);
const form = ref({
  cts_trade_id: '',
  reservation_category_id: '',
  structure_code: '',
  structure_name: '',
  effective_from: '',
  effective_to: '',
});
const items = ref<{ fee_head_id: string; course_year: string; amount: string }[]>([]);

const tradeOptions = computed(() => trades.value.map((x) => ({ value: String(x.id), label: x.name })));
const categoryOptions = computed(() => [
  { value: '', label: t('All categories') },
  ...categories.value.map((c) => ({ value: String(c.id), label: `${c.code} — ${c.name}` })),
]);
const headOptions = computed(() =>
  feeHeads.value.filter((h) => h.status === 'ACTIVE').map((h) => ({ value: String(h.id), label: `${h.head_code} — ${h.head_name}` })),
);
const yearOptions = [
  { value: '1', label: t('Year {n}', { n: 1 }) },
  { value: '2', label: t('Year {n}', { n: 2 }) },
];

function structureItemsLocal(s: FeeStructure): { head_code: string; course_year: number; amount: string }[] {
  const withItems = s as FeeStructure & { items?: { head_code: string; course_year: number; amount: string }[] };
  return withItems.items ?? [];
}

async function loadHeads(): Promise<void> {
  headError.value = null;
  if (!auth.activeOrgId || !canView.value) {
    feeHeads.value = [];
    return;
  }
  headsLoading.value = true;
  try {
    const result = await api.listFeeHeads(auth.activeOrgId, { institute_id: instituteId.value ?? undefined });
    feeHeads.value = result.feeHeads;
  } catch (err) {
    headError.value = err;
  } finally {
    headsLoading.value = false;
  }
}

function resetHeadForm(): void {
  headEditingId.value = null;
  headCode.value = '';
  headName.value = '';
  headRefundable.value = false;
  headSort.value = '';
  headFormError.value = null;
}

function openHeadEdit(head: FeeHead): void {
  headEditingId.value = head.id;
  headCode.value = head.head_code;
  headName.value = head.head_name;
  headRefundable.value = Boolean(head.is_refundable);
  headSort.value = String(head.sort_order);
  headFormError.value = null;
}

async function saveHead(): Promise<void> {
  if (!auth.activeOrgId) return;
  headFormError.value = null;
  if (!headCode.value.trim() || !headName.value.trim()) {
    headFormError.value = new Error(t('Enter the fee head code and name.'));
    return;
  }
  headSaving.value = true;
  try {
    const body: FeeHeadBody = {
      head_code: headCode.value.trim(),
      head_name: headName.value.trim(),
      is_refundable: headRefundable.value,
    };
    if (headSort.value.trim()) body.sort_order = Number(headSort.value);
    if (headEditingId.value !== null) {
      const update: FeeHeadUpdateBody = { ...body };
      await api.updateFeeHead(auth.activeOrgId, headEditingId.value, update);
      success.value = t('Fee head saved.');
    } else {
      await api.createFeeHead(auth.activeOrgId, body);
      success.value = t('Fee head added.');
    }
    resetHeadForm();
    await loadHeads();
    await loadStructures();
  } catch (err) {
    headFormError.value = err;
  } finally {
    headSaving.value = false;
  }
}

async function loadNormative(): Promise<void> {
  normativeError.value = null;
  if (!canView.value) {
    normativeFees.value = [];
    return;
  }
  normativeLoading.value = true;
  try {
    const result = await api.listNormativeFees(auth.activeInstitute?.state_id);
    normativeFees.value = result.normativeFees;
  } catch (err) {
    normativeError.value = err;
  } finally {
    normativeLoading.value = false;
  }
}

async function toggleHead(head: FeeHead): Promise<void> {
  if (!auth.activeOrgId) return;
  headError.value = null;
  try {
    await api.updateFeeHead(auth.activeOrgId, head.id, { status: head.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' });
    await loadHeads();
  } catch (err) {
    headError.value = err;
  }
}

async function loadStructures(): Promise<void> {
  structureError.value = null;
  if (!auth.activeOrgId || !canView.value) {
    structures.value = [];
    return;
  }
  structuresLoading.value = true;
  try {
    const result = await api.listFeeStructures(auth.activeOrgId, instituteId.value, { include_inactive: 'true' });
    structures.value = result.feeStructures;
  } catch (err) {
    structureError.value = err;
  } finally {
    structuresLoading.value = false;
  }
}

async function loadOptions(): Promise<void> {
  if (!auth.activeOrgId) return;
  try {
    const [tradeResult, categoryResult] = await Promise.all([
      api.listTrades(),
      auth.activeInstitute
        ? api.listReservationCategories(auth.activeInstitute.state_id)
        : api.listReservationCategories(),
    ]);
    trades.value = tradeResult.trades;
    categories.value = categoryResult.categories;
  } catch {
    // Keep the form usable; the API still validates the input.
  }
}

async function openForm(): Promise<void> {
  showForm.value = !showForm.value;
  formError.value = null;
  editingId.value = null;
  if (!showForm.value) return;
  form.value = {
    cts_trade_id: '',
    reservation_category_id: '',
    structure_code: '',
    structure_name: '',
    effective_from: '',
    effective_to: '',
  };
  items.value = [{ fee_head_id: '', course_year: '1', amount: '' }];
  await loadOptions();
}

async function openEdit(structure: FeeStructure): Promise<void> {
  if (!auth.activeOrgId) return;
  formError.value = null;
  await loadOptions();
  try {
    const result = await api.getFeeStructure(auth.activeOrgId, instituteId.value, structure.id);
    const s = result.feeStructure;
    editingId.value = s.id;
    form.value = {
      cts_trade_id: String(s.cts_trade_id),
      reservation_category_id: s.reservation_category_id === null ? '' : String(s.reservation_category_id),
      structure_code: s.structure_code,
      structure_name: s.structure_name,
      effective_from: s.effective_from.slice(0, 10),
      effective_to: s.effective_to ? s.effective_to.slice(0, 10) : '',
    };
    items.value = s.items.map((i) => ({
      fee_head_id: String(i.fee_head_id),
      course_year: String(i.course_year),
      amount: String(i.amount),
    }));
    if (items.value.length === 0) items.value.push({ fee_head_id: '', course_year: '1', amount: '' });
    showForm.value = true;
  } catch (err) {
    structureError.value = err;
  }
}

function addItem(): void {
  items.value.push({ fee_head_id: '', course_year: '1', amount: '' });
}

function removeItem(index: number): void {
  items.value.splice(index, 1);
}

async function saveStructure(): Promise<void> {
  if (!auth.activeOrgId) return;
  formError.value = null;
  const f = form.value;
  if (!f.cts_trade_id || !f.structure_code.trim() || !f.structure_name.trim() || !f.effective_from) {
    formError.value = new Error(t('Fill all required fee structure fields.'));
    return;
  }
  const parsedItems = items.value
    .filter((i) => i.fee_head_id && i.amount)
    .map((i) => ({ fee_head_id: Number(i.fee_head_id), course_year: (i.course_year === '2' ? 2 : 1) as 1 | 2, amount: Number(i.amount) }));
  if (parsedItems.length === 0) {
    formError.value = new Error(t('Add at least one fee structure item.'));
    return;
  }
  saving.value = true;
  try {
    const body: FeeStructureBody = {
      cts_trade_id: Number(f.cts_trade_id),
      reservation_category_id: f.reservation_category_id ? Number(f.reservation_category_id) : null,
      structure_code: f.structure_code.trim(),
      structure_name: f.structure_name.trim(),
      effective_from: f.effective_from,
      effective_to: f.effective_to || null,
      items: parsedItems,
    };
    if (editingId.value !== null) {
      await api.updateFeeStructure(auth.activeOrgId, instituteId.value, editingId.value, body);
      success.value = t('Fee structure saved.');
    } else {
      const result = await api.createFeeStructure(auth.activeOrgId, instituteId.value, body);
      success.value = t('Fee structure created (version {v}, draft).', { v: result.version_no });
    }
    showForm.value = false;
    editingId.value = null;
    await loadStructures();
  } catch (err) {
    formError.value = err;
  } finally {
    saving.value = false;
  }
}

async function activate(s: FeeStructure): Promise<void> {
  if (!auth.activeOrgId) return;
  structureError.value = null;
  try {
    await api.activateFeeStructure(auth.activeOrgId, instituteId.value, s.id);
    success.value = t('Fee structure activated.');
    await loadStructures();
  } catch (err) {
    structureError.value = err;
  }
}

async function copy(s: FeeStructure): Promise<void> {
  if (!auth.activeOrgId) return;
  structureError.value = null;
  try {
    const result = await api.copyFeeStructure(auth.activeOrgId, instituteId.value, s.id, {});
    success.value = t('Fee structure copied (version {v}, draft).', { v: result.version_no });
    await loadStructures();
  } catch (err) {
    structureError.value = err;
  }
}

onMounted(() => {
  void loadHeads();
  void loadStructures();
  void loadNormative();
});

watch(scopeKey, () => {
  success.value = '';
  showForm.value = false;
  resetHeadForm();
  void loadHeads();
  void loadStructures();
  void loadNormative();
});
</script>

<template>
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('Fee setup') }}</h1>
        <p class="m-0 mt-1">
          {{ instituteId === null ? t('Organization fee templates') : (auth.activeInstitute?.official_name ?? '') }}
        </p>
      </div>
      <Button v-if="canManageStructures" :label="showForm ? t('Close form') : t('Add fee structure')" @click="openForm" />
    </div>

    <Card v-if="!canView">
      <template #content>
        <p class="m-0">{{ t('You do not have permission to view fee setup.') }}</p>
      </template>
    </Card>

    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
      <FormAlert :error="error" />

      <Card>
        <template #title>{{ t('Fee heads') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <FormAlert :error="headError" />
            <div v-if="canManageHeads" class="flex flex-column gap-2">
              <FormAlert :error="headFormError" />
              <h3 class="m-0">{{ headEditingId === null ? t('Add fee head') : t('Edit fee head') }}</h3>
              <form class="grid formgrid" novalidate data-testid="fee-head-form" @submit.prevent="saveHead">
                <div class="field col-12 md:col-3">
                  <label for="fh-code">{{ t('Code *') }}</label>
                  <InputText id="fh-code" v-model="headCode" maxlength="40" placeholder="TUITION" fluid />
                </div>
                <div class="field col-12 md:col-3">
                  <label for="fh-name">{{ t('Name *') }}</label>
                  <InputText id="fh-name" v-model="headName" maxlength="150" fluid />
                </div>
                <div class="field col-12 md:col-2">
                  <label for="fh-sort">{{ t('Sort order') }}</label>
                  <InputText id="fh-sort" v-model="headSort" type="number" min="0" fluid />
                </div>
                <div class="field col-12 md:col-2 flex align-items-center gap-2">
                  <Checkbox v-model="headRefundable" input-id="fh-refund" binary />
                  <label for="fh-refund">{{ t('Refundable') }}</label>
                </div>
                <div class="field col-12 md:col-2 flex flex-wrap align-items-center gap-2">
                  <Button type="submit" :label="headSaving ? t('Saving…') : headEditingId === null ? t('Add fee head') : t('Save fee head')" :disabled="headSaving" />
                  <Button v-if="headEditingId !== null" type="button" severity="secondary" :label="t('Cancel')" @click="resetHeadForm" />
                </div>
              </form>
            </div>
            <p v-if="headsLoading && feeHeads.length === 0" class="m-0">{{ t('Loading…') }}</p>
            <p v-else-if="feeHeads.length === 0" class="m-0">{{ t('No fee heads yet.') }}</p>
            <DataTable v-else :value="feeHeads">
              <Column :header="t('Code')"><template #body="{ data }"><code>{{ data.head_code }}</code></template></Column>
              <Column :header="t('Name')"><template #body="{ data }">{{ data.head_name }}</template></Column>
              <Column :header="t('Refundable')"><template #body="{ data }">{{ data.is_refundable ? t('Yes') : t('No') }}</template></Column>
              <Column :header="t('Sort order')"><template #body="{ data }">{{ data.sort_order }}</template></Column>
              <Column :header="t('Status')"><template #body="{ data }"><Tag :value="t(data.status)" :severity="data.status === 'ACTIVE' ? 'success' : 'secondary'" /></template></Column>
              <Column v-if="canManageHeads" :header="t('Actions')">
                <template #body="{ data }">
                  <div class="flex flex-wrap gap-1">
                    <Button size="small" severity="secondary" data-testid="edit-head" :label="t('Edit')" @click="openHeadEdit(data)" />
                    <Button size="small" severity="secondary" :label="data.status === 'ACTIVE' ? t('Deactivate') : t('Activate')" @click="toggleHead(data)" />
                  </div>
                </template>
              </Column>
            </DataTable>
          </div>
        </template>
      </Card>

      <Card v-if="showForm && canManageStructures" v-reveal>
        <template #title>{{ editingId === null ? t('Add fee structure') : t('Edit fee structure') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <FormAlert :error="formError" />
            <form class="flex flex-column gap-3" novalidate @submit.prevent="saveStructure">
              <div class="grid formgrid">
                <div class="field col-12 md:col-4">
                  <label for="fs-trade">{{ t('Trade *') }}</label>
                  <Select v-model="form.cts_trade_id" input-id="fs-trade" :options="tradeOptions" option-label="label" option-value="value" :placeholder="t('Select trade')" />
                </div>
                <div class="field col-12 md:col-4">
                  <label for="fs-category">{{ t('Reservation category') }}</label>
                  <Select v-model="form.reservation_category_id" input-id="fs-category" :options="categoryOptions" :placeholder="categoryOptions[0]?.label" option-label="label" option-value="value" />
                </div>
                <div class="field col-12 md:col-4">
                  <label for="fs-code">{{ t('Structure code *') }}</label>
                  <InputText id="fs-code" v-model="form.structure_code" maxlength="50" fluid />
                </div>
                <div class="field col-12 md:col-4">
                  <label for="fs-name">{{ t('Structure name *') }}</label>
                  <InputText id="fs-name" v-model="form.structure_name" maxlength="150" fluid />
                </div>
                <div class="field col-12 md:col-4">
                  <label for="fs-from">{{ t('Effective from *') }}</label>
                  <InputText id="fs-from" v-model="form.effective_from" type="date" fluid />
                </div>
                <div class="field col-12 md:col-4">
                  <label for="fs-to">{{ t('Effective to') }}</label>
                  <InputText id="fs-to" v-model="form.effective_to" type="date" fluid />
                </div>
              </div>

              <div class="flex flex-column gap-2">
                <div class="flex align-items-center justify-content-between">
                  <h3 class="m-0">{{ t('Items') }}</h3>
                  <Button type="button" size="small" severity="secondary" :label="t('Add item')" @click="addItem" />
                </div>
                <div v-for="(item, index) in items" :key="index" class="grid formgrid">
                  <div class="field col-12 md:col-5">
                    <label :for="`fs-item-head-${index}`" class="text-sm">{{ t('Fee head') }}</label>
                    <Select v-model="item.fee_head_id" :input-id="`fs-item-head-${index}`" :options="headOptions" option-label="label" option-value="value" />
                  </div>
                  <div class="field col-12 md:col-3">
                    <label :for="`fs-item-year-${index}`" class="text-sm">{{ t('Course year') }}</label>
                    <Select v-model="item.course_year" :input-id="`fs-item-year-${index}`" :options="yearOptions" option-label="label" option-value="value" />
                  </div>
                  <div class="field col-12 md:col-3">
                    <label :for="`fs-item-amount-${index}`" class="text-sm">{{ t('Amount') }}</label>
                    <InputText :id="`fs-item-amount-${index}`" v-model="item.amount" type="number" min="0" step="0.01" fluid />
                  </div>
                  <div class="field col-12 md:col-1 flex align-items-end">
                    <Button type="button" size="small" severity="danger" :label="t('Remove')" @click="removeItem(index)" />
                  </div>
                </div>
              </div>

              <div class="flex flex-wrap gap-2">
                <Button type="submit" :label="saving ? t('Saving…') : t('Save fee structure')" :disabled="saving" />
                <Button type="button" severity="secondary" :label="t('Cancel')" @click="showForm = false; editingId = null" />
              </div>
            </form>
          </div>
        </template>
      </Card>

      <Card>
        <template #title>{{ t('Normative fee caps') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <FormAlert :error="normativeError" />
            <p class="m-0 text-sm">{{ t('Fee structures are validated against these caps for the institute state and national norms.') }}</p>
            <p v-if="normativeLoading && normativeFees.length === 0" class="m-0">{{ t('Loading…') }}</p>
            <p v-else-if="normativeFees.length === 0" class="m-0">{{ t('No normative fee caps found.') }}</p>
            <DataTable v-else :value="normativeFees">
              <Column :header="t('Trade type')"><template #body="{ data }">{{ t(data.trade_type) }}</template></Column>
              <Column :header="t('State')"><template #body="{ data }">{{ data.state_id === null ? t('National (DGT)') : data.state_id }}</template></Column>
              <Column :header="t('Base annual fee')"><template #body="{ data }">{{ data.base_annual_fee }}</template></Column>
              <Column :header="t('Escalation')">
                <template #body="{ data }">
                  {{ data.escalation_pct }}% {{ t(data.escalation_method) }}
                  <span v-if="data.escalation_start_year" class="text-sm"> ({{ t('from {year}', { year: data.escalation_start_year }) }})</span>
                </template>
              </Column>
              <Column :header="t('Effective')">
                <template #body="{ data }">{{ formatDate(data.effective_from) }} – {{ formatDate(data.effective_to) }}</template>
              </Column>
              <Column :header="t('Limit per year')">
                <template #body="{ data }"><div v-for="l in data.limits" :key="l.fee_year" class="text-sm">{{ l.fee_year }}: ₹{{ l.annual_fee }}</div></template>
              </Column>
              <Column :header="t('Yearly fee')">
                <template #body="{ data }">
                  <div v-for="y in data.yearly" :key="y.fee_year" class="text-sm">Y{{ y.fee_year }}: {{ y.annual_fee }}</div>
                  <span v-if="data.yearly.length === 0">—</span>
                </template>
              </Column>
              <Column :header="t('Source order')"><template #body="{ data }">{{ data.source_order_reference }}</template></Column>
            </DataTable>
          </div>
        </template>
      </Card>

      <Card>
        <template #title>{{ t('Fee structures') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <FormAlert :error="structureError" />
            <p v-if="structuresLoading && structures.length === 0" class="m-0">{{ t('Loading…') }}</p>
            <p v-else-if="structures.length === 0" class="m-0">{{ t('No fee structures yet.') }}</p>
            <DataTable v-else :value="structures" paginator :rows="15" :always-show-paginator="false">
              <Column :header="t('Code')">
                <template #body="{ data }">
                  <code>{{ data.structure_code }}</code>
                  <div class="text-sm">v{{ data.version_no }}</div>
                </template>
              </Column>
              <Column :header="t('Name')">
                <template #body="{ data }">
                  {{ data.structure_name }}
                  <div class="text-sm">{{ data.institute_name ?? t('Organization template') }}</div>
                </template>
              </Column>
              <Column :header="t('Trade')"><template #body="{ data }">{{ data.trade_name }}</template></Column>
              <Column :header="t('Category')"><template #body="{ data }">{{ data.reservation_category_name ?? '—' }}</template></Column>
              <Column :header="t('Effective')">
                <template #body="{ data }">{{ formatDate(data.effective_from) }} – {{ formatDate(data.effective_to) }}</template>
              </Column>
              <Column :header="t('Items')">
                <template #body="{ data }">
                  <div v-for="(item, idx) in structureItemsLocal(data)" :key="idx" class="text-sm">
                    {{ item.head_code }} (Y{{ item.course_year }}): {{ item.amount }}
                  </div>
                  <span v-if="structureItemsLocal(data).length === 0">—</span>
                </template>
              </Column>
              <Column :header="t('Status')">
                <template #body="{ data }">
                  <Tag :value="t(data.status)" :severity="data.status === 'ACTIVE' ? 'success' : data.status === 'DRAFT' ? 'info' : 'secondary'" />
                </template>
              </Column>
              <Column v-if="canManageStructures" :header="t('Actions')">
                <template #body="{ data }">
                  <div class="flex flex-wrap gap-1">
                    <Button
                      v-if="data.status === 'DRAFT' && canChangeTemplate(data)"
                      size="small"
                      severity="secondary"
                      :label="t('Edit')"
                      @click="openEdit(data)"
                    />
                    <Button v-if="data.status === 'DRAFT' && canChangeTemplate(data)" size="small" :label="t('Activate')" @click="activate(data)" />
                    <Button size="small" severity="secondary" :label="data.institute_id === null && instituteId !== null ? t('Copy to institute') : t('Copy')" @click="copy(data)" />
                  </div>
                </template>
              </Column>
            </DataTable>
          </div>
        </template>
      </Card>
    </template>
  </section>
</template>
