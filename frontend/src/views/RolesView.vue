<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Checkbox from 'primevue/checkbox';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Select from 'primevue/select';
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

const scopeOptions = computed(() => [
  { value: 'INSTITUTE', label: t('One institute') },
  { value: 'ORGANIZATION', label: t('Whole organization') },
]);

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

function toggle(perm: string, on: boolean): void {
  const next = new Set(chosen.value);
  if (on) next.add(perm);
  else next.delete(perm);
  chosen.value = next;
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
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('Roles and permissions') }}</h1>
        <p class="m-0 mt-1">{{ t('Built-in roles and your own roles. What each role can do.') }}</p>
      </div>
      <Button
        v-if="canManage && !auth.readOnly"
        data-testid="new-role"
        :label="t('New role')"
        @click="openNew()"
      />
    </div>

    <Card v-if="!canView">
      <template #content>
        <p class="m-0">{{ t('Only organization-wide staff with permission to view staff can see roles.') }}</p>
      </template>
    </Card>

    <template v-else>
      <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
      <FormAlert :error="error" />

      <Card v-if="showForm" data-testid="role-form">
        <template #title>{{ editingId === null ? t('New role') : t('Edit role') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <FormAlert :error="formError" />
            <form class="grid formgrid" novalidate @submit.prevent="save">
              <div class="field col-12 md:col-6">
                <label for="role-code">{{ t('Role code') }} *</label>
                <InputText id="role-code" v-model="code" type="text" maxlength="50" placeholder="CASHIER" :disabled="editingId !== null" fluid />
                <small>{{ t('Capital letters, digits and underscore. Cannot be changed later.') }}</small>
              </div>
              <div class="field col-12 md:col-6">
                <label for="role-name">{{ t('Role name') }} *</label>
                <InputText id="role-name" v-model="name" type="text" maxlength="100" fluid />
              </div>
              <div class="field col-12 md:col-6">
                <label for="role-scope">{{ t('Given for') }} *</label>
                <Select v-model="scope" input-id="role-scope" :options="scopeOptions" option-label="label" option-value="value" :disabled="editingId !== null" />
              </div>
              <div class="field col-12">
                <span class="font-semibold">{{ t('Permissions') }}</span>
                <small>{{ t('You can only give permissions that you have yourself.') }}</small>
                <div class="flex flex-column gap-3">
                  <fieldset v-for="[module, perms] in byModule" :key="module" class="m-0 p-2 border-1 border-round">
                    <legend class="text-sm font-semibold">{{ t(module) }}</legend>
                    <div class="flex flex-wrap gap-3">
                      <label v-for="p in perms" :key="p.code" class="flex align-items-center gap-2 text-sm">
                        <Checkbox
                          :input-id="`perm-${p.code}`"
                          :data-testid="`perm-${p.code}`"
                          :model-value="chosen.has(p.code)"
                          :binary="true"
                          :disabled="!heldByMe(p.code) && !chosen.has(p.code)"
                          @update:model-value="toggle(p.code, $event === true)"
                        />
                        <span><code>{{ p.code }}</code> <span class="text-sm">{{ p.description }}</span></span>
                      </label>
                    </div>
                  </fieldset>
                </div>
              </div>
              <div class="col-12 flex flex-wrap gap-2">
                <Button type="submit" :label="saving ? t('Saving…') : t('Save role')" :disabled="saving" />
                <Button type="button" severity="secondary" :label="t('Cancel')" @click="showForm = false" />
              </div>
            </form>
          </div>
        </template>
      </Card>

      <Card>
        <template #title>{{ t('Your roles') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <p v-if="loading && roles.length === 0" class="m-0">{{ t('Loading…') }}</p>
            <p v-else-if="custom.length === 0" class="m-0">{{ t('No custom roles yet. Make one from a built-in role with “Copy”.') }}</p>
            <DataTable v-else :value="custom" data-testid="custom-roles">
              <Column :header="t('Role')">
                <template #body="{ data }">
                  <span class="font-semibold">{{ data.name }}</span>
                  <div class="text-sm"><code>{{ data.code }}</code></div>
                </template>
              </Column>
              <Column :header="t('Given for')">
                <template #body="{ data }">{{ data.scope === 'ORGANIZATION' ? t('Whole organization') : t('One institute') }}</template>
              </Column>
              <Column :header="t('Permissions')">
                <template #body="{ data }"><span class="text-sm">{{ data.permissions.join(', ') || '—' }}</span></template>
              </Column>
              <Column>
                <template #body="{ data }">
                  <div v-if="canManage && !auth.readOnly" class="flex flex-wrap gap-2">
                    <Button size="small" severity="secondary" :label="t('Edit')" @click="openEdit(data)" />
                    <template v-if="pendingDeleteId === data.id">
                      <Button size="small" severity="danger" :label="t('Confirm delete')" @click="remove(data)" />
                      <Button size="small" severity="secondary" :label="t('Cancel')" @click="pendingDeleteId = null" />
                    </template>
                    <Button v-else size="small" severity="secondary" :label="t('Delete')" @click="pendingDeleteId = data.id" />
                  </div>
                </template>
              </Column>
            </DataTable>
          </div>
        </template>
      </Card>

      <Card>
        <template #title>{{ t('Built-in roles') }}</template>
        <template #content>
          <DataTable :value="builtIn">
            <Column :header="t('Role')">
              <template #body="{ data }">
                <span class="font-semibold">{{ t(data.name) }}</span>
                <div class="text-sm"><code>{{ data.code }}</code></div>
              </template>
            </Column>
            <Column :header="t('Given for')">
              <template #body="{ data }">{{ data.scope === 'ORGANIZATION' ? t('Whole organization') : t('One institute') }}</template>
            </Column>
            <Column :header="t('Permissions')">
              <template #body="{ data }"><span class="text-sm">{{ data.permissions.join(', ') }}</span></template>
            </Column>
            <Column>
              <template #body="{ data }">
                <Button
                  v-if="canManage && !auth.readOnly"
                  size="small"
                  severity="secondary"
                  :label="t('Copy')"
                  @click="openNew(data)"
                />
              </template>
            </Column>
          </DataTable>
        </template>
      </Card>
    </template>
  </section>
</template>
