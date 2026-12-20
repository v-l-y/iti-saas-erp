<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { api } from '../api';
import type { PermissionInfo, RoleInfo } from '../api/types';
import type { Permission } from '../auth/permissions';
import FormAlert from '../components/FormAlert.vue';
import { t } from '../i18n';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();

const roles = ref<RoleInfo[]>([]);
const catalogue = ref<PermissionInfo[]>([]);
const loading = ref(false);
const error = ref<unknown>(null);
const success = ref('');

// Create / edit form. editingId null = new role.
const showForm = ref(false);
const editingId = ref<number | null>(null);
const code = ref('');
const name = ref('');
const scope = ref<'INSTITUTE' | 'ORGANIZATION'>('INSTITUTE');
const chosen = ref<Set<string>>(new Set());
const formError = ref<unknown>(null);
const saving = ref(false);
const pendingDeleteId = ref<number | null>(null);

const canView = computed(() => auth.canOrg('members.view'));
const canManage = computed(() => auth.canOrg('members.manage'));

const byModule = computed(() => {
  const groups = new Map<string, PermissionInfo[]>();
  for (const p of catalogue.value) {
    if (!groups.has(p.module)) groups.set(p.module, []);
    groups.get(p.module)!.push(p);
  }
  return [...groups.entries()];
});

const builtIn = computed(() => roles.value.filter((r) => !r.custom));
const custom = computed(() => roles.value.filter((r) => r.custom));

/** The API refuses to give a permission you do not hold yourself, so those boxes are disabled. */
function heldByMe(code: string): boolean {
  return auth.canOrg(code as Permission);
}

async function load(): Promise<void> {
  error.value = null;
  if (!auth.activeOrgId || !canView.value) {
    roles.value = [];
    return;
  }
  loading.value = true;
  try {
    const result = await api.listRoles(auth.activeOrgId);
    roles.value = result.roles;
    catalogue.value = result.permissions;
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

function openNew(base?: RoleInfo): void {
  editingId.value = null;
  code.value = '';
  name.value = base ? t('{name} (copy)', { name: base.name }) : '';
  scope.value = base?.scope ?? 'INSTITUTE';
  chosen.value = new Set((base?.permissions ?? []).filter(heldByMe));
  formError.value = null;
  showForm.value = true;
}

function openEdit(role: RoleInfo): void {
  editingId.value = role.id;
  code.value = role.code;
  name.value = role.name;
  scope.value = role.scope;
  chosen.value = new Set(role.permissions);
  formError.value = null;
  showForm.value = true;
}

function toggle(perm: string, on: boolean): void {
  const next = new Set(chosen.value);
  if (on) next.add(perm);
  else next.delete(perm);
  chosen.value = next;
}

async function save(): Promise<void> {
  if (!auth.activeOrgId) return;
  formError.value = null;
  if (name.value.trim().length < 2 || (editingId.value === null && !/^[A-Za-z][A-Za-z0-9_]{1,49}$/.test(code.value.trim()))) {
    formError.value = new Error(t('Enter a role code (letters, digits, underscore) and a name.'));
    return;
  }
  saving.value = true;
  try {
    const permissions = [...chosen.value].sort();
    if (editingId.value === null) {
      await api.createRole(auth.activeOrgId, { code: code.value.trim().toUpperCase(), name: name.value.trim(), scope: scope.value, permissions });
      success.value = t('Role created.');
    } else {
      await api.updateRole(auth.activeOrgId, editingId.value, { name: name.value.trim(), permissions });
      success.value = t('Role saved.');
    }
    showForm.value = false;
    await load();
  } catch (err) {
    formError.value = err;
  } finally {
    saving.value = false;
  }
}

async function remove(role: RoleInfo): Promise<void> {
  if (!auth.activeOrgId) return;
  error.value = null;
  try {
    await api.deleteRole(auth.activeOrgId, role.id);
    success.value = t('Role deleted.');
    pendingDeleteId.value = null;
    await load();
  } catch (err) {
    error.value = err;
    pendingDeleteId.value = null;
  }
}

onMounted(() => void load());
watch(() => auth.activeOrgId, () => {
  showForm.value = false;
  success.value = '';
  void load();
});
</script>

<template>
  <section class="page">
    <div class="page-head">
      <div>
        <h1>{{ t('Roles and permissions') }}</h1>
        <p class="muted">{{ t('Built-in roles and your own roles. What each role can do.') }}</p>
      </div>
      <button v-if="canManage && !auth.readOnly" type="button" class="btn btn-primary" data-testid="new-role" @click="openNew()">
        {{ t('New role') }}
      </button>
    </div>

    <div v-if="!canView" class="card">
      <p>{{ t('Only organization-wide staff with permission to view staff can see roles.') }}</p>
    </div>

    <template v-else>
      <div v-if="success" class="alert alert-success" role="status">{{ success }}</div>
      <FormAlert :error="error" />

      <div v-if="showForm" class="card" data-testid="role-form">
        <h2>{{ editingId === null ? t('New role') : t('Edit role') }}</h2>
        <FormAlert :error="formError" />
        <form class="form-grid" novalidate @submit.prevent="save">
          <div class="field">
            <label for="role-code">{{ t('Role code') }} *</label>
            <input id="role-code" v-model="code" type="text" maxlength="50" placeholder="CASHIER" :disabled="editingId !== null" />
            <p class="hint">{{ t('Capital letters, digits and underscore. Cannot be changed later.') }}</p>
          </div>
          <div class="field">
            <label for="role-name">{{ t('Role name') }} *</label>
            <input id="role-name" v-model="name" type="text" maxlength="100" />
          </div>
          <div class="field">
            <label for="role-scope">{{ t('Given for') }} *</label>
            <select id="role-scope" v-model="scope" :disabled="editingId !== null">
              <option value="INSTITUTE">{{ t('One institute') }}</option>
              <option value="ORGANIZATION">{{ t('Whole organization') }}</option>
            </select>
          </div>
          <div class="field field-wide">
            <span class="label">{{ t('Permissions') }}</span>
            <p class="hint">{{ t('You can only give permissions that you have yourself.') }}</p>
            <div class="perm-groups">
              <fieldset v-for="[module, perms] in byModule" :key="module" class="perm-group">
                <legend>{{ t(module) }}</legend>
                <label v-for="p in perms" :key="p.code" class="check" :class="{ disabled: !heldByMe(p.code) && !chosen.has(p.code) }">
                  <input
                    type="checkbox"
                    :value="p.code"
                    :checked="chosen.has(p.code)"
                    :disabled="!heldByMe(p.code) && !chosen.has(p.code)"
                    :data-testid="`perm-${p.code}`"
                    @change="toggle(p.code, ($event.target as HTMLInputElement).checked)"
                  />
                  <span><code>{{ p.code }}</code> <span class="muted small">{{ p.description }}</span></span>
                </label>
              </fieldset>
            </div>
          </div>
          <div class="form-actions field-wide">
            <button type="submit" class="btn btn-primary" :disabled="saving">{{ saving ? t('Saving…') : t('Save role') }}</button>
            <button type="button" class="btn btn-secondary" @click="showForm = false">{{ t('Cancel') }}</button>
          </div>
        </form>
      </div>

      <div class="card">
        <h2>{{ t('Your roles') }}</h2>
        <p v-if="loading && roles.length === 0" class="muted">{{ t('Loading…') }}</p>
        <p v-else-if="custom.length === 0" class="muted">{{ t('No custom roles yet. Make one from a built-in role with “Copy”.') }}</p>
        <div v-else class="table-wrap">
          <table class="data-table" data-testid="custom-roles">
            <thead>
              <tr><th>{{ t('Role') }}</th><th>{{ t('Given for') }}</th><th>{{ t('Permissions') }}</th><th></th></tr>
            </thead>
            <tbody>
              <tr v-for="role in custom" :key="role.id">
                <td><strong>{{ role.name }}</strong><div class="muted small"><code>{{ role.code }}</code></div></td>
                <td>{{ role.scope === 'ORGANIZATION' ? t('Whole organization') : t('One institute') }}</td>
                <td class="small">{{ role.permissions.join(', ') || '—' }}</td>
                <td class="actions">
                  <template v-if="canManage && !auth.readOnly">
                    <button type="button" class="btn btn-secondary btn-small" @click="openEdit(role)">{{ t('Edit') }}</button>
                    <template v-if="pendingDeleteId === role.id">
                      <button type="button" class="btn btn-danger btn-small" @click="remove(role)">{{ t('Confirm delete') }}</button>
                      <button type="button" class="btn btn-secondary btn-small" @click="pendingDeleteId = null">{{ t('Cancel') }}</button>
                    </template>
                    <button v-else type="button" class="btn btn-secondary btn-small" @click="pendingDeleteId = role.id">{{ t('Delete') }}</button>
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h2>{{ t('Built-in roles') }}</h2>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>{{ t('Role') }}</th><th>{{ t('Given for') }}</th><th>{{ t('Permissions') }}</th><th></th></tr>
            </thead>
            <tbody>
              <tr v-for="role in builtIn" :key="role.id">
                <td><strong>{{ t(role.name) }}</strong><div class="muted small"><code>{{ role.code }}</code></div></td>
                <td>{{ role.scope === 'ORGANIZATION' ? t('Whole organization') : t('One institute') }}</td>
                <td class="small">{{ role.permissions.join(', ') }}</td>
                <td class="actions">
                  <button v-if="canManage && !auth.readOnly" type="button" class="btn btn-secondary btn-small" @click="openNew(role)">{{ t('Copy') }}</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </section>
</template>
