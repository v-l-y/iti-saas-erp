<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Select from 'primevue/select';
import { api } from '../api';
import type { CalendarEvent, CalendarEventType, Intake } from '../api/types';
import { codeLabel, formatDate } from '../format';
import { t } from '../i18n';
import FormAlert from './FormAlert.vue';

const TYPES: CalendarEventType[] = ['EXAM_FORM', 'CBT_EXAM', 'PRACTICAL_EXAM', 'RESULT', 'HOLIDAY', 'OTHER'];

const events = ref<CalendarEvent[]>([]);
const intakes = ref<Intake[]>([]);
const error = ref<unknown>(null);
const success = ref('');
const saving = ref(false);
const editing = ref<number | null>(null);
const empty = () => ({ academic_intake_id: null as number | null, course_year: 0, event_type: 'HOLIDAY' as CalendarEventType, title: '', start_date: '', end_date: '', source_order_reference: '' });
const form = ref(empty());

const typeOptions = TYPES.map((value) => ({ value, label: t(codeLabel(value)) }));
const yearOptions = [{ value: 0, label: t('Both years') }, ...[1, 2].map((n) => ({ value: n, label: t('Year {n}', { n }) }))];
const intakeLabel = (session: string, pattern: string) => `${session} · ${t(pattern.replaceAll('_', ' '))}`;
const intakeOptions = computed(() => intakes.value.map((i) => ({ value: i.id, label: intakeLabel(i.session_label, i.training_pattern) })));

async function load(): Promise<void> {
  try {
    [events.value, intakes.value] = await Promise.all([api.listCalendarEvents().then((r) => r.events), api.listIntakes().then((r) => r.intakes)]);
  } catch (err) {
    error.value = err;
  }
}

function edit(event: CalendarEvent | null): void {
  editing.value = event?.id ?? null;
  success.value = '';
  error.value = null;
  form.value = event
    ? { academic_intake_id: event.academic_intake_id, course_year: event.course_year ?? 0, event_type: event.event_type, title: event.title, start_date: event.start_date, end_date: event.end_date ?? '', source_order_reference: event.source_order_reference ?? '' }
    : empty();
}

async function run(action: () => Promise<unknown>, message: string): Promise<void> {
  error.value = null;
  success.value = '';
  saving.value = true;
  try {
    await action();
    edit(null);
    success.value = message;
    await load();
  } catch (err) {
    error.value = err;
  } finally {
    saving.value = false;
  }
}

async function save(): Promise<void> {
  const f = form.value;
  if (f.academic_intake_id === null || !f.title.trim() || !f.start_date || !f.source_order_reference.trim()) {
    error.value = new Error(t('Fill in the intake, title, start date and order reference.'));
    return;
  }
  const body = { academic_intake_id: f.academic_intake_id, course_year: f.course_year || null, event_type: f.event_type, title: f.title.trim(), start_date: f.start_date, end_date: f.end_date || null, source_order_reference: f.source_order_reference.trim() };
  const eventId = editing.value;
  await run(() => (eventId === null ? api.createCalendarEvent(body) : api.updateCalendarEvent(eventId, body)), t('Saved.'));
}

onMounted(load);
</script>

<template>
  <Card data-testid="calendar-events">
    <template #title>{{ t('Calendar of the training year') }}</template>
    <template #content>
      <div class="flex flex-column gap-3">
        <p class="m-0">{{ t('Exam forms, exams, results and holidays from the orders of DGT or the State. Every institute sees them on its dashboard; holidays are left out when working days are filled.') }}</p>
        <FormAlert :error="error" />
        <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
        <form class="grid formgrid" novalidate @submit.prevent="save">
          <div class="field col-12 md:col-3">
            <label for="ce-intake">{{ t('Intake') }} *</label>
            <Select v-model="form.academic_intake_id" input-id="ce-intake" :options="intakeOptions" option-label="label" option-value="value" fluid />
          </div>
          <div class="field col-6 md:col-3">
            <label for="ce-type">{{ t('Type') }}</label>
            <Select v-model="form.event_type" input-id="ce-type" :options="typeOptions" option-label="label" option-value="value" fluid />
          </div>
          <div class="field col-6 md:col-2">
            <label for="ce-year">{{ t('Course year') }}</label>
            <Select v-model="form.course_year" input-id="ce-year" :options="yearOptions" option-label="label" option-value="value" fluid />
          </div>
          <div class="field col-12 md:col-4">
            <label for="ce-title">{{ t('Title') }} *</label>
            <InputText id="ce-title" v-model="form.title" maxlength="150" fluid />
          </div>
          <div class="field col-6 md:col-3">
            <label for="ce-start">{{ t('Start date') }} *</label>
            <InputText id="ce-start" v-model="form.start_date" type="date" fluid />
          </div>
          <div class="field col-6 md:col-3">
            <label for="ce-end">{{ t('End date') }}</label>
            <InputText id="ce-end" v-model="form.end_date" type="date" fluid />
          </div>
          <div class="field col-12 md:col-6">
            <label for="ce-source">{{ t('Source order reference') }} *</label>
            <InputText id="ce-source" v-model="form.source_order_reference" maxlength="255" fluid />
          </div>
          <div class="col-12 flex gap-2">
            <Button type="submit" :label="editing === null ? t('Add') : t('Save')" :disabled="saving" />
            <Button v-if="editing !== null" type="button" severity="secondary" :label="t('Cancel')" @click="edit(null)" />
          </div>
        </form>
        <p v-if="events.length === 0" class="m-0">{{ t('No entries found.') }}</p>
        <DataTable v-else :value="events" paginator :rows="15" :always-show-paginator="false" scrollable>
          <Column :header="t('Date')"><template #body="{ data }">{{ formatDate(data.start_date) }}<template v-if="data.end_date"> – {{ formatDate(data.end_date) }}</template></template></Column>
          <Column :header="t('Type')"><template #body="{ data }">{{ t(codeLabel(data.event_type)) }}</template></Column>
          <Column :header="t('Title')"><template #body="{ data }">{{ data.title }}</template></Column>
          <Column :header="t('Intake')"><template #body="{ data }">{{ intakeLabel(data.session_label, data.training_pattern) }}<template v-if="data.course_year"> · {{ t('Year {n}', { n: data.course_year }) }}</template></template></Column>
          <Column :header="t('Source order reference')"><template #body="{ data }">{{ data.source_order_reference ?? '—' }}</template></Column>
          <Column>
            <template #body="{ data }">
              <div class="flex gap-1">
                <Button variant="text" size="small" :label="t('Edit')" @click="edit(data)" />
                <Button variant="text" size="small" severity="danger" :label="t('Remove')" :disabled="saving" @click="run(() => api.deleteCalendarEvent(data.id), t('Removed.'))" />
              </div>
            </template>
          </Column>
        </DataTable>
      </div>
    </template>
  </Card>
</template>
