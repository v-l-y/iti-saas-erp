<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Message from 'primevue/message';
import Tag from 'primevue/tag';
import { api } from '../api';
import type { NotificationOverview, NotificationRule } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import MasterForm from '../components/MasterForm.vue';
import { formatDate } from '../format';
import { t } from '../i18n';
import { useAuthStore } from '../stores/auth';
import type { MasterField } from './masterFields';

const auth = useAuthStore();
const instituteId = computed(() => auth.activeInstituteId);
const canManage = computed(() => instituteId.value !== null && auth.canInInstitute('setup.manage', instituteId.value));

const RULE_TEXT = {
  FEE_DUE: { name: 'Fee reminder', about: 'To every trainee who owes fees, unless a later due date was agreed at the last payment.' },
  COMPLIANCE_DIGEST: { name: 'Compliance reminder', about: 'To the Principal, with the number of urgent and other open items.' },
} as const;
const CHANNEL_TEXT = { EMAIL: 'Email', SMS: 'SMS', WHATSAPP: 'WhatsApp' } as const;

const data = ref<NotificationOverview | null>(null);
const error = ref<unknown>(null);
const formError = ref<unknown>(null);
const success = ref('');
const saving = ref(false);
const editing = ref<NotificationRule | null>(null);
const values = ref<Record<string, string>>({});

const fields = computed<MasterField[]>(() => [
  { key: 'is_enabled', label: 'Switched on', type: 'checkbox' },
  { key: 'channel', label: 'Send by', type: 'select', required: true, options: Object.entries(CHANNEL_TEXT).map(([value, label]) => ({ value, label: data.value?.channels.includes(value as 'SMS') ? t(label) : t('{channel} (not set up on the server)', { channel: t(label) }) })) },
  { key: 'language', label: 'Language', type: 'select', required: true, options: [{ value: 'hi', label: 'हिंदी' }, { value: 'en', label: 'English' }] },
  { key: 'every_days', label: 'Repeat after (days)', type: 'number', required: true, min: 7, max: 90, hint: 'The same person does not get this message again earlier.' },
]);

let latest = 0;
async function load(): Promise<void> {
  const ticket = ++latest;
  if (!auth.activeOrgId || instituteId.value === null) return;
  error.value = null;
  try {
    const result = await api.notifications(auth.activeOrgId, instituteId.value);
    if (ticket === latest) data.value = result;
  } catch (err) {
    if (ticket === latest) {
      data.value = null;
      error.value = err;
    }
  }
}

function edit(rule: NotificationRule): void {
  editing.value = rule;
  formError.value = null;
  success.value = '';
  values.value = { is_enabled: rule.is_enabled ? '1' : '0', channel: rule.channel, language: rule.language, every_days: String(rule.every_days) };
}

async function run(action: () => Promise<unknown>, done: string, target: typeof error): Promise<void> {
  saving.value = true;
  target.value = null;
  success.value = '';
  try {
    await action();
    editing.value = null;
    success.value = done;
    await load();
  } catch (err) {
    target.value = err;
  } finally {
    saving.value = false;
  }
}

function save(): void {
  const rule = editing.value;
  if (!rule) return;
  const v = values.value;
  void run(() => api.saveNotificationRule(auth.activeOrgId!, instituteId.value!, rule.rule_code, { is_enabled: v.is_enabled === '1', channel: v.channel!, language: v.language!, every_days: Number(v.every_days) }), t('Saved.'), formError);
}

const retry = (id: number): void => void run(() => api.retryNotification(auth.activeOrgId!, instituteId.value!, id), t('The message will be sent again.'), error);

onMounted(() => void load());
watch([() => auth.activeOrgId, instituteId], () => {
  editing.value = null;
  success.value = '';
  void load();
});
</script>

<template>
  <section class="flex flex-column gap-3">
    <div>
      <h1 class="m-0">{{ t('Messages') }}</h1>
      <p class="m-0 mt-1">{{ t('Automatic messages of this institute. They are sent between 9 and 19 o\'clock, only after you switch them on.') }}</p>
    </div>
    <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
    <FormAlert :error="error" />
    <Card v-if="instituteId === null"><template #content><p class="m-0">{{ t('Select an institute first.') }}</p></template></Card>
    <MasterForm v-if="editing" v-model="values" :title="RULE_TEXT[editing.rule_code].name" :fields="fields" :saving="saving" :error="formError" @submit="save" @cancel="editing = null" />
    <template v-if="data">
      <Message v-if="data.channels.length === 0" severity="warn" :closable="false">{{ t('No email or SMS provider is set up on the server yet, so nothing can be sent. Ask the platform team.') }}</Message>
      <Card>
        <template #content>
          <DataTable :value="data.rules" data-testid="notification-rules">
            <Column :header="t('Message')">
              <template #body="{ data: rule }">
                <span class="font-semibold">{{ t(RULE_TEXT[rule.rule_code as 'FEE_DUE'].name) }}</span>
                <div class="text-sm">{{ t(RULE_TEXT[rule.rule_code as 'FEE_DUE'].about) }}</div>
              </template>
            </Column>
            <Column :header="t('Status')"><template #body="{ data: rule }"><Tag :value="rule.is_enabled ? t('On') : t('Off')" :severity="rule.is_enabled ? 'success' : 'secondary'" /></template></Column>
            <Column :header="t('Send by')"><template #body="{ data: rule }">{{ t(CHANNEL_TEXT[rule.channel as 'SMS']) }}</template></Column>
            <Column :header="t('Repeat after (days)')"><template #body="{ data: rule }">{{ rule.every_days }}</template></Column>
            <Column :header="t('Last checked')"><template #body="{ data: rule }">{{ formatDate(rule.last_run_on) }}</template></Column>
            <Column v-if="canManage" :header="t('Actions')"><template #body="{ data: rule }"><Button size="small" severity="secondary" :label="t('Change')" @click="edit(rule)" /></template></Column>
          </DataTable>
        </template>
      </Card>
      <Card>
        <template #title>{{ t('Last 100 messages') }}</template>
        <template #content>
          <p v-if="data.messages.length === 0" class="m-0">{{ t('No messages yet.') }}</p>
          <DataTable v-else :value="data.messages" paginator :rows="15" :always-show-paginator="false" data-testid="notification-messages">
            <Column :header="t('Date')"><template #body="{ data: m }">{{ formatDate(m.created_at) }}</template></Column>
            <Column :header="t('Message')"><template #body="{ data: m }">{{ t(RULE_TEXT[m.template_code as 'FEE_DUE'].name) }}</template></Column>
            <Column :header="t('Send by')"><template #body="{ data: m }">{{ t(CHANNEL_TEXT[m.channel as 'SMS']) }}</template></Column>
            <Column :header="t('To')"><template #body="{ data: m }">{{ m.recipient }}</template></Column>
            <Column :header="t('Status')">
              <template #body="{ data: m }">
                <Tag :value="t(m.status)" :severity="m.status === 'SENT' ? 'success' : m.status === 'FAILED' ? 'danger' : 'secondary'" />
                <div v-if="m.last_error" class="text-sm">{{ m.last_error }}</div>
              </template>
            </Column>
            <Column v-if="canManage" :header="t('Actions')"><template #body="{ data: m }"><Button v-if="m.status === 'FAILED'" size="small" severity="secondary" :label="t('Send again')" :disabled="saving" @click="retry(m.id)" /></template></Column>
          </DataTable>
        </template>
      </Card>
    </template>
  </section>
</template>
