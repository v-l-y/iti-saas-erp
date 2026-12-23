<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import { api } from '../api';
import type { AdmissionPolicy, AdmissionPolicyBody, District, HorizontalQuota, ReservationCategory, StateSummary, Trade, TradeException } from '../api/types';
import FormAlert from './FormAlert.vue';
import MasterForm from './MasterForm.vue';
import { t } from '../i18n';
import { CATEGORY_FIELDS, DISTRICT_FIELDS, POLICY_FIELDS, QUOTA_FIELDS, emptyValues, exceptionFields, type MasterField } from '../views/masterFields';

type Kind = 'policy' | 'category' | 'quota' | 'district' | 'exception';

const states = ref<StateSummary[]>([]);
const current = ref<StateSummary | null>(null);
const policy = ref<AdmissionPolicy | null>(null);
const categories = ref<ReservationCategory[]>([]);
const quotas = ref<HorizontalQuota[]>([]);
const districts = ref<District[]>([]);
const exceptions = ref<TradeException[]>([]);
const trades = ref<Trade[]>([]);
const search = ref('');
const loading = ref(false);
const error = ref<unknown>(null);
const success = ref('');

const editor = ref<{ kind: Kind; id: number | null } | null>(null);
const values = ref<Record<string, string>>({});
const formError = ref<unknown>(null);
const saving = ref(false);

const matching = (name: string, code = '') => `${name} ${code}`.toLowerCase().includes(search.value.trim().toLowerCase());
const shownStates = computed(() => states.value.filter((s) => matching(s.name, s.code)));

const TITLES: Record<Kind, [string, string]> = {
  policy: ['How the state admits', 'How the state admits'],
  category: ['Add seat category', 'Edit seat category'],
  quota: ['Add quota', 'Edit quota'],
  district: ['Add district', 'Edit district'],
  exception: ['Add entry rule for a trade', 'Edit entry rule for a trade'],
};
const fields = computed<MasterField[]>(() => {
  const e = editor.value;
  if (!e) return [];
  if (e.kind === 'policy') return POLICY_FIELDS;
  if (e.kind === 'district') return DISTRICT_FIELDS;
  if (e.kind === 'exception') return exceptionFields(trades.value).filter((f) => e.id === null || f.key !== 'cts_trade_id');
  // Admissions refer to the code, so it is typed once.
  return (e.kind === 'category' ? CATEGORY_FIELDS : QUOTA_FIELDS).filter((f) => e.id === null || f.key !== 'code');
});
const title = computed(() => (editor.value ? TITLES[editor.value.kind][editor.value.id === null ? 0 : 1] : ''));
const policyRows = computed(() => POLICY_FIELDS.map((field) => {
  const raw = policy.value?.[field.key as keyof AdmissionPolicy];
  const label = field.options?.find((o) => o.value === raw)?.label;
  return { key: field.key, label: field.label, value: label ? t(label) : raw === null || raw === undefined ? '—' : String(raw) };
}));

async function loadStates(): Promise<void> {
  states.value = (await api.platformStates()).states;
}

let latest = 0;
async function loadState(stateId: number): Promise<void> {
  const ticket = ++latest;
  loading.value = true;
  error.value = null;
  try {
    const [p, c, q, d, e] = await Promise.all([
      api.admissionPolicy(stateId), api.listReservationCategories(stateId), api.listHorizontalQuotas(stateId), api.listDistricts(stateId), api.tradeExceptions(stateId),
    ]);
    if (ticket !== latest) return;
    policy.value = p.policy;
    categories.value = c.categories;
    quotas.value = q.quotas;
    districts.value = d.districts;
    exceptions.value = e.exceptions;
  } catch (err) {
    if (ticket === latest) error.value = err;
  } finally {
    if (ticket === latest) loading.value = false;
  }
}

async function open(state: StateSummary): Promise<void> {
  current.value = state;
  policy.value = null;
  categories.value = [];
  quotas.value = [];
  districts.value = [];
  exceptions.value = [];
  success.value = '';
  await loadState(state.id);
}

async function back(): Promise<void> {
  latest += 1;
  current.value = null;
  editor.value = null;
  error.value = null;
  try {
    await loadStates();
  } catch (err) {
    error.value = err;
  }
}

async function edit(kind: Kind, id: number | null, row: object | null = null): Promise<void> {
  success.value = '';
  formError.value = null;
  if (kind === 'exception' && trades.value.length === 0) {
    try {
      trades.value = (await api.listTrades()).trades;
    } catch (err) {
      error.value = err;
      return;
    }
  }
  editor.value = { kind, id };
  const next = emptyValues(fields.value);
  const record = (row ?? {}) as Record<string, unknown>;
  for (const field of fields.value) {
    const raw = record[field.key];
    if (raw === undefined || raw === null) {
      if (kind === 'policy' && field.options) next[field.key] = 'NOT_SET';
    } else next[field.key] = typeof raw === 'boolean' ? (raw ? '1' : '0') : String(raw);
  }
  values.value = next;
}

const text = (key: string) => String(values.value[key] ?? '').trim();
const orNull = (key: string) => text(key) || null;
const numberOrNull = (key: string) => (text(key) ? Number(text(key)) : null);

async function send(kind: Kind, id: number | null, stateId: number): Promise<unknown> {
  if (kind === 'policy') {
    return api.saveAdmissionPolicy(stateId, {
      authority_name: orNull('authority_name'), portal_url: orNull('portal_url'), counselling_name: orNull('counselling_name'),
      domicile_rule: text('domicile_rule') as AdmissionPolicyBody['domicile_rule'], medical_rule: text('medical_rule') as AdmissionPolicyBody['medical_rule'],
      dst_min_age_years: numberOrNull('dst_min_age_years'), caution_money_rule: text('caution_money_rule') as AdmissionPolicyBody['caution_money_rule'],
      notes: orNull('notes'), source_reference: text('source_reference'),
    });
  }
  if (kind === 'category') {
    const body = { name: text('name'), sidh_category: text('sidh_category') as ReservationCategory['sidh_category'] };
    return id === null ? api.createReservationCategory({ state_id: stateId, code: text('code'), ...body }) : api.updateReservationCategory(id, body);
  }
  if (kind === 'quota') {
    const body = { name: text('name'), is_disability: text('is_disability') === '1' };
    return id === null ? api.createHorizontalQuota({ state_id: stateId, code: text('code'), ...body }) : api.updateHorizontalQuota(id, body);
  }
  if (kind === 'district') {
    const body = { name: text('name'), lgd_code: numberOrNull('lgd_code') };
    return id === null ? api.createDistrict({ state_id: stateId, ...body }) : api.updateDistrict(id, body);
  }
  return api.saveTradeException(stateId, id ?? Number(text('cts_trade_id')), {
    min_age_years: numberOrNull('min_age_years'), min_qualification: orNull('min_qualification') as TradeException['min_qualification'],
    science_required: text('science_required') === '1', source_reference: text('source_reference'),
  });
}

async function submit(): Promise<void> {
  if (!editor.value || !current.value) return;
  if (fields.value.some((f) => f.required && !text(f.key))) {
    formError.value = new Error(t('Fill in all the fields marked *.'));
    return;
  }
  saving.value = true;
  formError.value = null;
  try {
    await send(editor.value.kind, editor.value.id, current.value.id);
    editor.value = null;
    success.value = t('Saved.');
    await loadState(current.value.id);
  } catch (err) {
    formError.value = err;
  } finally {
    saving.value = false;
  }
}

async function removeException(row: TradeException): Promise<void> {
  if (!current.value) return;
  success.value = '';
  try {
    await api.removeTradeException(current.value.id, row.cts_trade_id);
    await loadState(current.value.id);
  } catch (err) {
    error.value = err;
  }
}

onMounted(async () => {
  loading.value = true;
  try {
    await loadStates();
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <div class="flex flex-column gap-4" data-testid="state-rules">
    <FormAlert :error="error" />
    <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>

    <Card v-if="!current">
      <template #title>{{ t('States and Union Territories') }}</template>
      <template #content>
        <div class="flex flex-column gap-3">
          <p class="m-0">{{ t('Where no rule is entered for a state, the software refuses nothing on that point. Enter the rules from the prospectus of the state.') }}</p>
          <div class="field m-0">
            <label for="sr-search">{{ t('Search') }}</label>
            <InputText id="sr-search" v-model="search" fluid />
          </div>
          <p v-if="loading" class="m-0">{{ t('Loading…') }}</p>
          <DataTable v-else :value="shownStates" data-testid="state-list">
            <Column :header="t('State')"><template #body="{ data }">{{ data.name }} ({{ data.code }})</template></Column>
            <Column :header="t('Districts')"><template #body="{ data }">{{ data.districts }}</template></Column>
            <Column :header="t('Institutes')"><template #body="{ data }">{{ data.institutes }}</template></Column>
            <Column :header="t('Admission rules')"><template #body="{ data }">{{ data.has_policy ? t('Entered') : t('Not entered') }}</template></Column>
            <Column :header="t('Reservation')"><template #body="{ data }">{{ data.reservation_year ?? t('Not entered') }}</template></Column>
            <Column>
              <template #body="{ data }"><Button size="small" severity="secondary" :label="t('Open')" :aria-label="`${t('Open')} ${data.name}`" @click="open(data)" /></template>
            </Column>
          </DataTable>
        </div>
      </template>
    </Card>

    <template v-else>
      <div class="flex flex-wrap align-items-center gap-3">
        <Button severity="secondary" :label="t('Back to the states')" @click="back" />
        <h2 class="m-0">{{ current.name }}</h2>
      </div>

      <MasterForm v-if="editor" v-model="values" :title="title" :fields="fields" :saving="saving" :error="formError" @submit="submit" @cancel="editor = null" />

      <p v-if="loading" class="m-0">{{ t('Loading…') }}</p>
      <template v-else-if="!editor">
        <Card data-testid="state-policy">
          <template #title>{{ t('How the state admits') }}</template>
          <template #content>
            <div class="flex flex-column gap-3">
              <p v-if="!policy" class="m-0">{{ t('Not entered') }}</p>
              <dl v-else class="grid m-0">
                <div v-for="row in policyRows" :key="row.key" class="col-12 md:col-6">
                  <dt class="text-sm">{{ t(row.label) }}</dt>
                  <dd class="m-0" style="overflow-wrap: anywhere">{{ row.value }}</dd>
                </div>
              </dl>
              <div><Button :label="t('Edit')" data-testid="edit-policy" @click="edit('policy', current.id, policy)" /></div>
            </div>
          </template>
        </Card>

        <Card>
          <template #title>{{ t('Seat categories') }}</template>
          <template #content>
            <div class="flex flex-column gap-3">
              <p class="m-0">{{ t('SIDH knows only General, OBC, SC and ST, so each category of the state is reported as one of them. Percentages are entered under Reservation.') }}</p>
              <DataTable :value="categories" data-testid="state-categories">
                <Column :header="t('Code')"><template #body="{ data }"><code>{{ data.code }}</code></template></Column>
                <Column :header="t('Name')"><template #body="{ data }">{{ data.name }}</template></Column>
                <Column :header="t('Category on SIDH')"><template #body="{ data }">{{ t(data.sidh_category) }}</template></Column>
                <Column><template #body="{ data }"><Button size="small" severity="secondary" :label="t('Edit')" @click="edit('category', data.id, data)" /></template></Column>
              </DataTable>
              <div><Button severity="secondary" :label="t('Add seat category')" @click="edit('category', null)" /></div>
            </div>
          </template>
        </Card>

        <Card>
          <template #title>{{ t('Quotas across all categories') }}</template>
          <template #content>
            <div class="flex flex-column gap-3">
              <p v-if="quotas.length === 0" class="m-0">{{ t('Not entered') }}</p>
              <DataTable v-else :value="quotas" data-testid="state-quotas">
                <Column :header="t('Code')"><template #body="{ data }"><code>{{ data.code }}</code></template></Column>
                <Column :header="t('Name')"><template #body="{ data }">{{ data.name }}</template></Column>
                <Column :header="t('Needs a disability certificate')"><template #body="{ data }">{{ data.is_disability ? t('Yes') : t('No') }}</template></Column>
                <Column><template #body="{ data }"><Button size="small" severity="secondary" :label="t('Edit')" @click="edit('quota', data.id, data)" /></template></Column>
              </DataTable>
              <div><Button severity="secondary" :label="t('Add quota')" @click="edit('quota', null)" /></div>
            </div>
          </template>
        </Card>

        <Card>
          <template #title>{{ t('Trades with other entry rules than DGT') }}</template>
          <template #content>
            <div class="flex flex-column gap-3">
              <p v-if="exceptions.length === 0" class="m-0">{{ t('None: the rules of DGT apply.') }}</p>
              <DataTable v-else :value="exceptions" data-testid="state-exceptions">
                <Column :header="t('Trade')"><template #body="{ data }">{{ data.trade_name }}</template></Column>
                <Column :header="t('Minimum age')"><template #body="{ data }">{{ data.min_age_years ?? '—' }}</template></Column>
                <Column :header="t('Minimum qualification')"><template #body="{ data }">{{ data.min_qualification ?? '—' }}</template></Column>
                <Column :header="t('Science and Mathematics needed')"><template #body="{ data }">{{ data.science_required ? t('Yes') : t('No') }}</template></Column>
                <Column :header="t('Source order reference')"><template #body="{ data }">{{ data.source_reference }}</template></Column>
                <Column>
                  <template #body="{ data }">
                    <div class="flex flex-wrap gap-2">
                      <Button size="small" severity="secondary" :label="t('Edit')" @click="edit('exception', data.cts_trade_id, data)" />
                      <Button size="small" severity="danger" :label="t('Remove')" @click="removeException(data)" />
                    </div>
                  </template>
                </Column>
              </DataTable>
              <div><Button severity="secondary" :label="t('Add entry rule for a trade')" @click="edit('exception', null)" /></div>
            </div>
          </template>
        </Card>

        <Card>
          <template #title>{{ t('Districts') }} ({{ districts.length }})</template>
          <template #content>
            <div class="flex flex-column gap-3">
              <DataTable :value="districts" paginator :rows="10" :always-show-paginator="false" data-testid="state-districts">
                <Column :header="t('Name')"><template #body="{ data }">{{ data.name }}</template></Column>
                <Column :header="t('LGD code')"><template #body="{ data }">{{ data.lgd_code ?? '—' }}</template></Column>
                <Column><template #body="{ data }"><Button size="small" severity="secondary" :label="t('Edit')" @click="edit('district', data.id, data)" /></template></Column>
              </DataTable>
              <div><Button severity="secondary" :label="t('Add district')" @click="edit('district', null)" /></div>
            </div>
          </template>
        </Card>
      </template>
    </template>
  </div>
</template>
