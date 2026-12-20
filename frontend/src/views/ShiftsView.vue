<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { api } from '../api';
import type { Shift, ShiftBody } from '../api/types';
import FormAlert from '../components/FormAlert.vue';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();

const shifts = ref<Shift[]>([]);
const loading = ref(false);
const error = ref<unknown>(null);
const success = ref('');

const code = ref('');
const name = ref('');
const startTime = ref('');
const endTime = ref('');
const formError = ref<unknown>(null);
const saving = ref(false);

const instituteId = computed(() => auth.activeInstituteId);
const canView = computed(
  () => instituteId.value !== null && auth.canInInstitute('setup.view', instituteId.value),
);
const canManage = computed(
  () => instituteId.value !== null && auth.canInInstitute('setup.manage', instituteId.value),
);

function formatTime(value: string): string {
  return value ? value.slice(0, 5) : '—';
}

async function load(): Promise<void> {
  error.value = null;
  if (!auth.activeOrgId || instituteId.value === null || !canView.value) {
    shifts.value = [];
    return;
  }
  loading.value = true;
  try {
    const result = await api.listShifts(auth.activeOrgId, instituteId.value);
    shifts.value = result.shifts;
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

function resetForm(): void {
  code.value = '';
  name.value = '';
  startTime.value = '';
  endTime.value = '';
  formError.value = null;
}

async function addShift(): Promise<void> {
  if (!auth.activeOrgId || instituteId.value === null) return;
  formError.value = null;
  if (!code.value.trim() || !name.value.trim() || !startTime.value || !endTime.value) {
    formError.value = new Error('Enter shift code, name, start time and end time.');
    return;
  }
  saving.value = true;
  try {
    const body: ShiftBody = {
      code: code.value.trim(),
      name: name.value.trim(),
      start_time: startTime.value,
      end_time: endTime.value,
    };
    await api.createShift(auth.activeOrgId, instituteId.value, body);
    resetForm();
    success.value = 'Shift added.';
    await load();
  } catch (err) {
    formError.value = err;
  } finally {
    saving.value = false;
  }
}

onMounted(() => {
  void load();
});

watch(
  () => [auth.activeOrgId, auth.activeInstituteId],
  () => {
    success.value = '';
    resetForm();
    void load();
  },
);
</script>

<template>
  <section class="page">
    <div class="page-head">
      <div>
        <h1>Shifts</h1>
        <p class="muted">
          {{ auth.activeInstitute?.official_name ?? 'No institute selected' }} · शिफ्ट समय
        </p>
      </div>
    </div>

    <div v-if="instituteId === null" class="card empty-state">
      <p>Select an institute in the header to manage shifts.</p>
      <RouterLink v-if="auth.canOrg('institute.manage')" :to="{ name: 'institute-new' }" class="btn btn-primary">
        Add institute
      </RouterLink>
    </div>

    <div v-else-if="!canView" class="card">
      <p>You do not have permission to view shifts for this institute.</p>
    </div>

    <template v-else>
      <div v-if="success" class="alert alert-success" role="status">{{ success }}</div>
      <FormAlert :error="error" />

      <div v-if="canManage" class="card">
        <h2>Add shift</h2>
        <FormAlert :error="formError" />
        <form class="form-grid" novalidate @submit.prevent="addShift">
          <div class="field">
            <label for="shift-code">Shift code *</label>
            <input id="shift-code" v-model="code" type="text" required maxlength="20" placeholder="S1" />
            <p class="hint">Example: S1, S2 · उदाहरण: S1, S2</p>
          </div>
          <div class="field">
            <label for="shift-name">Shift name *</label>
            <input id="shift-name" v-model="name" type="text" required maxlength="60" placeholder="Shift 1" />
          </div>
          <div class="field">
            <label for="shift-start">Start time *</label>
            <input id="shift-start" v-model="startTime" type="time" required />
          </div>
          <div class="field">
            <label for="shift-end">End time *</label>
            <input id="shift-end" v-model="endTime" type="time" required />
            <p class="hint">End time must be after start time. · समाप्ति समय प्रारंभ समय के बाद होना चाहिए।</p>
          </div>
          <div class="form-actions field-wide">
            <button type="submit" class="btn btn-primary" :disabled="saving">
              {{ saving ? 'Adding…' : 'Add shift' }}
            </button>
          </div>
        </form>
      </div>

      <div class="card">
        <h2>Institute shifts</h2>
        <div v-if="loading && shifts.length === 0" class="muted">Loading shifts…</div>
        <p v-else-if="shifts.length === 0" class="muted">No shifts added yet.</p>
        <div v-else class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Start time</th>
                <th>End time</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="shift in shifts" :key="shift.id">
                <td><code>{{ shift.code }}</code></td>
                <td>{{ shift.name }}</td>
                <td>{{ formatTime(shift.start_time) }}</td>
                <td>{{ formatTime(shift.end_time) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </section>
</template>
