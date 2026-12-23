<script setup lang="ts">
import { t } from '../i18n';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Message from 'primevue/message';
import Tab from 'primevue/tab';
import TabList from 'primevue/tablist';
import TabPanel from 'primevue/tabpanel';
import TabPanels from 'primevue/tabpanels';
import Tabs from 'primevue/tabs';
import Tag from 'primevue/tag';
import { api } from '../api';
import { API_BASE_URL } from '../api/client';
import type { AcademicSession, AffiliationEvent, ComplianceOverview, ComplianceRecord, DstMou, InstituteStaff, NimsStatus, State, SubjectRole, TradeUnit } from '../api/types';
import { readAsBase64 } from '../api/upload';
import FormAlert from '../components/FormAlert.vue';
import MasterForm from '../components/MasterForm.vue';
import { formatDate, indianToday } from '../format';
import { useAuthStore } from '../stores/auth';
import {
  assignmentFields, eventFields, eventLabels, eventStatusFields, gradingFields, mouFields, nimsFields, nimsLabels, oneDateField, reasonFields, recordFields, recordLabels, reminderText,
  staffFields, staffTypeLabels, statusLabels, subjectLabels, toBody, type Values,
} from './complianceFields';
import type { MasterField } from './masterFields';

const auth = useAuthStore();
const instituteId = computed(() => auth.activeInstituteId);
const canView = computed(() => instituteId.value !== null && auth.canInInstitute('compliance.view', instituteId.value));
const canManage = computed(() => instituteId.value !== null && auth.canInInstitute('compliance.manage', instituteId.value));

const overview = ref<ComplianceOverview | null>(null);
const staff = ref<InstituteStaff[]>([]);
const mous = ref<DstMou[]>([]);
const events = ref<AffiliationEvent[]>([]);
const records = ref<ComplianceRecord[]>([]);
const units = ref<TradeUnit[]>([]);
const states = ref<State[]>([]);
const sessions = ref<AcademicSession[]>([]);
const tab = ref('overview');
const loading = ref(false);
const saving = ref(false);
const error = ref<unknown>(null);
const formError = ref<unknown>(null);
const success = ref('');

const unitName = (u: { trade_name: string | null; unit_no: number | null; sidh_shift_no?: number }) => t('{trade}, unit {unit}', { trade: u.trade_name ?? '', unit: u.unit_no ?? '' }) + (u.sidh_shift_no ? ` · ${t('SIDH shift {n}', { n: u.sidh_shift_no })}` : '');
const unitOptions = computed(() => units.value.filter((u) => u.status === 'ACTIVE').map((u) => ({ value: String(u.id), label: unitName(u) })));
const otherInstitutes = computed(() => auth.institutes.filter((i) => i.id !== instituteId.value).map((i) => ({ value: String(i.id), label: i.official_name })));
const severity = (status: string) => (({ APPROVED: 'success', REJECTED: 'danger', TERMINATED: 'danger', EXPIRED: 'danger', DRAFT: 'secondary', WITHDRAWN: 'secondary', NOT_REGISTERED: 'secondary' }) as const)[status as 'APPROVED'] ?? 'warn';
const isInstructor = (s: InstituteStaff) => !['PRINCIPAL', 'OFFICE', 'OTHER'].includes(s.staff_type);

let latest = 0;
async function load(): Promise<void> {
  const ticket = ++latest;
  const org = auth.activeOrgId;
  const inst = instituteId.value;
  if (!org || inst === null || !canView.value) return;
  loading.value = true;
  try {
    const [o, s, m, e, r, u, st, se] = await Promise.all([
      api.getComplianceOverview(org, inst), api.listInstituteStaff(org, inst), api.listDstMous(org, inst), api.listAffiliationEvents(org, inst), api.listComplianceRecords(org, inst),
      api.listTradeUnits(org, inst), api.listStates(), api.listAcademicSessions(),
    ]);
    if (ticket !== latest) return;
    overview.value = o;
    staff.value = s.staff;
    mous.value = m.mous;
    events.value = e.events;
    records.value = r.records;
    units.value = u.tradeUnits;
    states.value = st.states;
    sessions.value = se.sessions;
  } catch (err) {
    if (ticket === latest) error.value = err;
  } finally {
    if (ticket === latest) loading.value = false;
  }
}

// —— One form at a time, described by its fields ——
type Scan = { original_name: string; content_base64: string } | null;
interface OpenForm { title: string; fields: MasterField[]; done: string; send: (body: Record<string, unknown>, file: Scan) => [method: 'POST' | 'PUT' | 'PATCH', path: string, body: object] }
const form = ref<OpenForm | null>(null);
const values = ref<Values>({});
const file = ref<File | null>(null);
const formBox = ref<HTMLElement | null>(null);

async function open(next: OpenForm, initial: Record<string, unknown> = {}): Promise<void> {
  success.value = '';
  formError.value = null;
  file.value = null;
  values.value = Object.fromEntries(next.fields.map((f) => [f.key, initial[f.key] === null || initial[f.key] === undefined ? '' : String(initial[f.key])]));
  form.value = next;
  await nextTick();
  formBox.value?.scrollIntoView?.({ block: 'nearest' });
}
async function send(method: 'POST' | 'PUT' | 'PATCH', path: string, body: object, done: string, target: typeof error): Promise<void> {
  target.value = null;
  success.value = '';
  saving.value = true;
  try {
    await api.saveCompliance(auth.activeOrgId!, instituteId.value!, method, path, body);
    form.value = null;
    await load();
    success.value = done;
  } catch (err) {
    target.value = err;
  } finally {
    saving.value = false;
  }
}
async function submit(): Promise<void> {
  const current = form.value!;
  const { body, missing } = toBody(current.fields, values.value);
  if (missing) {
    formError.value = new Error(t('Fill in: {field}', { field: missing }));
    return;
  }
  const scan = file.value ? { original_name: file.value.name, content_base64: await readAsBase64(file.value) } : null;
  await send(...current.send(body, scan), current.done, formError);
}
const act = (method: 'POST' | 'PATCH', path: string, body: object, done: string) => send(method, path, body, done, error);

const addStaff = () => open({ title: t('New staff member'), fields: staffFields(), done: t('Staff member saved.'), send: (b) => ['POST', '/staff', b] }, { staff_type: 'TRADE_INSTRUCTOR', employment_type: 'REGULAR' });
const editStaff = (s: InstituteStaff) => open({ title: t('Change {name}', { name: s.full_name }), fields: staffFields(), done: t('Staff member saved.'), send: (b) => ['PATCH', `/staff/${s.id}`, b] }, s);
const setNims = (s: InstituteStaff) => open({ title: t('NIMS status of {name}', { name: s.full_name }), fields: nimsFields(), done: t('NIMS status saved.'), send: (b) => ['POST', `/staff/${s.id}/nims`, b] }, { status: s.nims_status, authorized_iti_mis_code: s.authorized_iti_mis_code, iprn: s.iprn, on: indianToday() });
const assign = (s: InstituteStaff) => open({ title: t('Give {name} a trade unit', { name: s.full_name }), fields: assignmentFields(unitOptions.value), done: t('Trade unit assigned.'), send: (b) => ['POST', `/staff/${s.id}/assignments`, b] }, { subject_role: s.staff_type === 'TRADE_INSTRUCTOR' ? 'TRADE' : s.staff_type, assigned_from: indianToday() });
const relieve = (s: InstituteStaff) => open({ title: t('{name} has left', { name: s.full_name }), fields: oneDateField('relieving_date', t('Last day')), done: t('Staff member marked as left.'), send: (b) => ['POST', `/staff/${s.id}/relieve`, b] }, { relieving_date: indianToday() });
const endAssignment = (id: number) => open({ title: t('End the assignment'), fields: oneDateField('assigned_to', t('Last day')), done: t('Assignment ended.'), send: (b) => ['PATCH', `/assignments/${id}`, b] }, { assigned_to: indianToday() });

const stateOptions = computed(() => states.value.map((s) => ({ value: String(s.id), label: s.name })));
const addMou = () => open({ title: t('New DST MoU'), fields: mouFields(unitOptions.value, stateOptions.value), done: t('MoU saved as a draft.'), send: (b) => ['POST', '/dst-mous', b] }, { conversion_type: 'CONVERSION_OF_EXISTING_UNIT' });
const editMou = (m: DstMou) => open({ title: t('Change the MoU with {company}', { company: m.industry_name }), fields: mouFields(unitOptions.value, stateOptions.value).slice(1), done: t('MoU saved as a draft.'), send: (b) => ['PATCH', `/dst-mous/${m.id}`, b] }, m);
const uploadMou = (m: DstMou, kind: 'mou' | 'ojt-plan') => open({
  title: kind === 'mou' ? t('Signed MoU with {company}', { company: m.industry_name }) : t('OJT plan with {company}', { company: m.industry_name }),
  fields: [{ key: 'file', label: t('Scan (PDF or photo)'), type: 'file', required: true, hint: kind === 'mou' ? undefined : t('Signed by the Principal, the trade instructor and the company supervisor.') }],
  done: t('File saved.'),
  send: (_, scan) => ['PUT', `/dst-mous/${m.id}/files/${kind}`, scan ?? {}],
});
const approveMou = (m: DstMou) => open({ title: t('DGT approved the MoU with {company}', { company: m.industry_name }), fields: [{ key: 'dgt_order_reference', label: t('Order number'), type: 'text', required: true, maxlength: 255 }], done: t('MoU approved.'), send: (b) => ['POST', `/dst-mous/${m.id}/status`, { action: 'approve', ...b }] });
const endMou = (m: DstMou, action: 'reject' | 'terminate') => open({ title: action === 'reject' ? t('DGT rejected the MoU with {company}', { company: m.industry_name }) : t('End the MoU with {company}', { company: m.industry_name }), fields: reasonFields(t('Reason')), done: t('Status saved.'), send: (b) => ['POST', `/dst-mous/${m.id}/status`, { action, ...b }] });

const addEvent = () => open({ title: t('New application or order'), fields: eventFields(unitOptions.value, otherInstitutes.value), done: t('Application saved.'), send: (b) => ['POST', '/affiliation-events', b] }, { event_type: 'RENEWAL' });
const moveEvent = (e: AffiliationEvent) => open({ title: t('Update: {what}', { what: eventLabels()[e.event_type] }), fields: eventStatusFields(e), done: t('Status saved.'), send: (b, scan) => ['POST', `/affiliation-events/${e.id}/status`, { ...b, file: scan }] }, { ...e, status: e.status === 'DRAFT' ? 'APPLIED' : 'APPROVED' });
const isOpenEvent = (e: AffiliationEvent) => ['DRAFT', 'APPLIED', 'UNDER_INSPECTION'].includes(e.status);

const addRecord = () => open({ title: t('New record'), fields: recordFields(), done: t('Record saved.'), send: (b, scan) => ['POST', '/records', { ...b, file: scan }] }, { record_type: 'WATER_QUALITY_TEST', record_date: indianToday() });
const removeRecord = (r: ComplianceRecord) => open({ title: t('Remove {title}', { title: r.title }), fields: reasonFields(t('Reason')), done: t('Record removed.'), send: (b) => ['POST', `/records/${r.id}/remove`, b] });
const addGrading = () => open({ title: t('DGT grading'), fields: gradingFields(sessions.value.map((s) => ({ value: String(s.id), label: s.label }))), done: t('Grading saved.'), send: (b) => ['PUT', '/gradings', b] });

async function openFile(path: string): Promise<void> {
  try {
    const { url } = await api.getComplianceFile(auth.activeOrgId!, instituteId.value!, path);
    window.open(`${API_BASE_URL}${url}`, '_blank', 'noopener');
  } catch (err) {
    error.value = err;
  }
}

onMounted(() => void load());
watch(() => [auth.activeOrgId, auth.activeInstituteId], () => {
  error.value = null;
  success.value = '';
  form.value = null;
  overview.value = null;
  [staff, mous, events, records, units].forEach((list) => { list.value = []; });
  void load();
});
watch(tab, () => { form.value = null; success.value = ''; error.value = null; });
</script>

<template>
  <section class="flex flex-column gap-3">
    <div>
      <h1 class="m-0">{{ t('Compliance') }}</h1>
      <p class="m-0 mt-1">{{ auth.activeInstitute?.official_name ?? t('No institute selected') }}</p>
    </div>
    <Card v-if="instituteId === null || !canView">
      <template #content><p class="m-0">{{ instituteId === null ? t('Select an institute in the header.') : t('You do not have permission to view compliance for this institute.') }}</p></template>
    </Card>
    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
      <FormAlert :error="error" />
      <div v-if="form" ref="formBox">
        <MasterForm v-model="values" :title="form.title" :fields="form.fields" :saving="saving" :error="formError" @submit="submit" @cancel="form = null" @file="(_, chosen) => (file = chosen)" />
      </div>
      <p v-if="loading && !overview" class="m-0">{{ t('Loading…') }}</p>
      <Tabs v-else-if="overview" v-model:value="tab">
        <TabList>
          <Tab value="overview">{{ t('To do ({n})', { n: overview.reminders.length }) }}</Tab>
          <Tab value="staff">{{ t('Instructors') }}</Tab>
          <Tab value="dst">{{ t('DST') }}</Tab>
          <Tab value="affiliation">{{ t('Affiliation') }}</Tab>
          <Tab value="records">{{ t('Records') }}</Tab>
        </TabList>
        <TabPanels>
          <TabPanel value="overview">
            <p v-if="overview.reminders.length === 0" class="m-0">{{ t('Nothing is due.') }}</p>
            <ul v-else class="list-none p-0 m-0 flex flex-column gap-2">
              <li v-for="(r, i) in overview.reminders" :key="i" class="flex align-items-start gap-2">
                <Tag :value="r.urgent ? t('Urgent') : t('To do')" :severity="r.urgent ? 'danger' : 'warn'" />
                <span>{{ reminderText(r) }}</span>
              </li>
            </ul>
          </TabPanel>

          <TabPanel value="staff">
            <div class="flex flex-column gap-3 align-items-start">
              <Button v-if="canManage" :label="t('Add staff member')" @click="addStaff" />
              <DataTable :value="staff" paginator :rows="15" :always-show-paginator="false" data-key="id" class="w-full">
                <template #empty>{{ t('No staff entered yet.') }}</template>
                <Column :header="t('Name')"><template #body="{ data }">{{ data.full_name }}<br /><small>{{ data.employee_code }} · {{ staffTypeLabels()[data.staff_type as 'OTHER'] }} · {{ data.designation }}</small></template></Column>
                <Column :header="t('NIMS')">
                  <template #body="{ data }">
                    <span v-if="!isInstructor(data)">—</span>
                    <template v-else><Tag :value="nimsLabels()[data.nims_status as NimsStatus]" :severity="severity(data.nims_status)" /><br /><small>{{ t('IPRN') }}: {{ data.iprn ?? '—' }}</small></template>
                  </template>
                </Column>
                <Column :header="t('Trade units')">
                  <template #body="{ data }">
                    <div v-for="a in (data as InstituteStaff).assignments" :key="a.id" class="flex flex-wrap align-items-center gap-2 mb-1">
                      <span>{{ unitName(a) }} · {{ subjectLabels()[a.subject_role as SubjectRole] }}<br /><small>{{ formatDate(a.assigned_from) }} – {{ formatDate(a.assigned_to) }}</small></span>
                      <Tag :value="a.nims_mapping_status === 'MAPPED' ? t('Mapped on NIMS') : t('Not mapped')" :severity="a.nims_mapping_status === 'MAPPED' ? 'success' : 'secondary'" />
                      <template v-if="canManage && data.status === 'ACTIVE' && !a.assigned_to">
                        <Button size="small" variant="text" :label="a.nims_mapping_status === 'MAPPED' ? t('Mapping removed') : t('Mapped')" :disabled="saving" @click="act('PATCH', `/assignments/${a.id}`, { nims_mapped: a.nims_mapping_status !== 'MAPPED' }, t('Mapping saved.'))" />
                        <Button size="small" variant="text" severity="secondary" :label="t('End')" :disabled="saving" @click="endAssignment(a.id)" />
                      </template>
                    </div>
                  </template>
                </Column>
                <Column :header="t('Actions')">
                  <template #body="{ data }">
                    <span v-if="data.status === 'RELIEVED'">{{ t('Left on {date}', { date: formatDate(data.relieving_date) }) }}</span>
                    <div v-else-if="canManage" class="flex flex-wrap gap-1">
                      <Button size="small" severity="secondary" :label="t('Change')" :aria-label="`${t('Change')} ${data.full_name}`" @click="editStaff(data)" />
                      <Button v-if="isInstructor(data)" size="small" severity="secondary" :label="t('NIMS')" :aria-label="`${t('NIMS')} ${data.full_name}`" @click="setNims(data)" />
                      <Button v-if="isInstructor(data)" size="small" severity="secondary" :label="t('Assign unit')" :aria-label="`${t('Assign unit')} ${data.full_name}`" @click="assign(data)" />
                      <Button size="small" variant="text" severity="danger" :label="t('Has left')" :aria-label="`${t('Has left')} ${data.full_name}`" @click="relieve(data)" />
                    </div>
                  </template>
                </Column>
              </DataTable>
            </div>
          </TabPanel>

          <TabPanel value="dst">
            <div class="flex flex-column gap-3 align-items-start">
              <Button v-if="canManage && unitOptions.length > 0" :label="t('Add MoU')" @click="addMou" />
              <DataTable :value="mous" paginator :rows="15" :always-show-paginator="false" data-key="id" class="w-full">
                <template #empty>{{ t('No DST MoU entered.') }}</template>
                <Column :header="t('Trade unit')"><template #body="{ data }">{{ unitName(data) }}</template></Column>
                <Column :header="t('Company')"><template #body="{ data }">{{ data.industry_name }}<br /><small>{{ t('{n} employees', { n: data.industry_employees ?? '—' }) }}</small></template></Column>
                <Column :header="t('MoU')"><template #body="{ data }">{{ formatDate(data.mou_start_date) }} – {{ formatDate(data.mou_end_date) }}</template></Column>
                <Column :header="t('Status')"><template #body="{ data }"><Tag :value="statusLabels()[data.status]" :severity="severity(data.status)" /><br /><small>{{ data.dgt_order_reference }}</small></template></Column>
                <Column :header="t('Actions')">
                  <template #body="{ data }">
                    <div class="flex flex-wrap gap-1">
                      <Button v-if="data.has_mou_file" size="small" variant="text" :label="t('View MoU')" @click="openFile(`/dst-mous/${data.id}/files/mou`)" />
                      <Button v-if="data.has_ojt_plan" size="small" variant="text" :label="t('View OJT plan')" @click="openFile(`/dst-mous/${data.id}/files/ojt-plan`)" />
                      <template v-if="canManage">
                        <template v-if="data.status === 'DRAFT' || data.status === 'REJECTED'">
                          <Button size="small" severity="secondary" :label="t('Change')" @click="editMou(data)" />
                          <Button size="small" severity="secondary" :label="t('Upload MoU')" @click="uploadMou(data, 'mou')" />
                          <Button size="small" severity="secondary" :label="t('Upload OJT plan')" @click="uploadMou(data, 'ojt-plan')" />
                          <Button v-if="data.status === 'DRAFT'" size="small" :label="t('Submitted to DGT')" :disabled="saving" @click="act('POST', `/dst-mous/${data.id}/status`, { action: 'submit' }, t('Status saved.'))" />
                        </template>
                        <template v-if="data.status === 'SUBMITTED'">
                          <Button size="small" :label="t('Approved by DGT')" @click="approveMou(data)" />
                          <Button size="small" variant="text" severity="danger" :label="t('Rejected by DGT')" @click="endMou(data, 'reject')" />
                        </template>
                        <Button v-if="data.status === 'APPROVED'" size="small" variant="text" severity="danger" :label="t('End')" @click="endMou(data, 'terminate')" />
                      </template>
                    </div>
                  </template>
                </Column>
              </DataTable>
            </div>
          </TabPanel>

          <TabPanel value="affiliation">
            <div class="flex flex-column gap-3 align-items-start">
              <p class="m-0">{{ t('Affiliation from {from} until {until}', { from: formatDate(overview.institute.affiliation_granted_on), until: formatDate(overview.institute.affiliation_valid_until) }) }}</p>
              <Button v-if="canManage" :label="t('Add application or order')" @click="addEvent" />
              <DataTable :value="events" paginator :rows="15" :always-show-paginator="false" data-key="id" class="w-full">
                <template #empty>{{ t('No applications entered.') }}</template>
                <Column :header="t('What')"><template #body="{ data }">{{ eventLabels()[data.event_type as 'OTHER'] }}<br /><small>{{ data.trade_name ? unitName(data) : data.new_value?.official_name ?? data.new_value?.address_line ?? data.remarks }}</small></template></Column>
                <Column :header="t('Application')"><template #body="{ data }">{{ data.portal_application_no ?? '—' }}<br /><small>{{ formatDate(data.applied_on) }}</small></template></Column>
                <Column :header="t('Order')"><template #body="{ data }">{{ data.order_number ?? '—' }}<br /><small>{{ formatDate(data.order_date) }}</small></template></Column>
                <Column :header="t('Status')"><template #body="{ data }"><Tag :value="statusLabels()[data.status]" :severity="severity(data.status)" /></template></Column>
                <Column :header="t('Actions')">
                  <template #body="{ data }">
                    <Button v-if="data.has_file" size="small" variant="text" :label="t('View file')" @click="openFile(`/affiliation-events/${data.id}/file`)" />
                    <Button v-if="canManage && isOpenEvent(data)" size="small" :label="t('Update')" @click="moveEvent(data)" />
                  </template>
                </Column>
              </DataTable>
              <h2 class="m-0">{{ t('DGT grading') }}</h2>
              <p class="m-0">{{ t('Private candidates are possible only in a government ITI graded 2.0 or more.') }}</p>
              <ul v-if="overview.gradings.length > 0" class="m-0 pl-3"><li v-for="g in overview.gradings" :key="g.academic_session_id">{{ g.session_label }}: {{ g.grading_score }} · {{ g.source_reference }}</li></ul>
              <Button v-if="canManage && sessions.length > 0" severity="secondary" :label="t('Add grading')" @click="addGrading" />
            </div>
          </TabPanel>

          <TabPanel value="records">
            <div class="flex flex-column gap-3 align-items-start">
              <Button v-if="canManage" :label="t('Add record')" @click="addRecord" />
              <DataTable :value="records" paginator :rows="15" :always-show-paginator="false" data-key="id" class="w-full">
                <template #empty>{{ t('No records entered.') }}</template>
                <Column :header="t('Record')"><template #body="{ data }">{{ recordLabels()[data.record_type as 'OTHER'] }}<br /><small>{{ data.title }}</small></template></Column>
                <Column :header="t('Date')"><template #body="{ data }">{{ formatDate(data.record_date) }}</template></Column>
                <Column :header="t('Valid until')"><template #body="{ data }">{{ formatDate(data.valid_until) }}</template></Column>
                <Column :header="t('Next due on')"><template #body="{ data }">{{ formatDate(data.next_due_date) }}</template></Column>
                <Column :header="t('Actions')">
                  <template #body="{ data }">
                    <Button v-if="data.has_file" size="small" variant="text" :label="t('View file')" @click="openFile(`/records/${data.id}/file`)" />
                    <Button v-if="canManage" size="small" variant="text" severity="danger" :label="t('Remove')" :aria-label="`${t('Remove')} ${data.title}`" @click="removeRecord(data)" />
                  </template>
                </Column>
              </DataTable>
            </div>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </template>
  </section>
</template>
