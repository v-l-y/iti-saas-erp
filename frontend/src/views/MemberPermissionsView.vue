<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { api } from '../api';
import type { Member, PermissionInfo, PermissionOverride, RoleInfo } from '../api/types';
import type { Permission } from '../auth/permissions';
import FormAlert from '../components/FormAlert.vue';
import { t } from '../i18n';
import { useAuthStore } from '../stores/auth';

type Choice = 'ROLE' | 'GRANT' | 'DENY';

const auth = useAuthStore();
const route = useRoute();
const membershipId = computed(() => Number(route.params.membershipId));

const member = ref<Member | null>(null);
const role = ref<RoleInfo | null>(null);
const catalogue = ref<PermissionInfo[]>([]);
const choices = ref<Record<string, Choice>>({});
const loading = ref(false);
const saving = ref(false);
const error = ref<unknown>(null);
const success = ref('');

const canManage = computed(() => auth.canOrg('members.manage') && !auth.readOnly);
const isSelf = computed(() => member.value?.user_id === auth.user?.id);
const isAdmin = computed(() => member.value?.role_code === 'ORG_ADMIN');
const editable = computed(() => canManage.value && !isSelf.value && !isAdmin.value);

function fromRole(code: string): boolean {
  return role.value?.permissions.includes(code) ?? false;
}
function effective(code: string): boolean {
  const c = choices.value[code] ?? 'ROLE';
  return c === 'GRANT' || (c === 'ROLE' && fromRole(code));
}

async function load(): Promise<void> {
  if (!auth.activeOrgId) return;
  loading.value = true;
  error.value = null;
  try {
    const [members, roles, current] = await Promise.all([
      api.listMembers(auth.activeOrgId),
      api.listRoles(auth.activeOrgId),
      api.getMembershipPermissions(auth.activeOrgId, membershipId.value),
    ]);
    member.value = members.members.find((m) => m.id === membershipId.value) ?? null;
    role.value = roles.roles.find((r) => r.code === member.value?.role_code) ?? null;
    catalogue.value = roles.permissions;
    const saved = new Map(current.overrides.map((o) => [o.permission_code, o.effect]));
    choices.value = Object.fromEntries(roles.permissions.map((p) => [p.code, (saved.get(p.code) ?? 'ROLE') as Choice]));
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

async function save(): Promise<void> {
  if (!auth.activeOrgId) return;
  saving.value = true;
  error.value = null;
  success.value = '';
  try {
    const overrides: PermissionOverride[] = Object.entries(choices.value)
      .filter(([, c]) => c !== 'ROLE')
      .map(([permission_code, c]) => ({ permission_code, effect: c as 'GRANT' | 'DENY' }));
    await api.setMembershipPermissions(auth.activeOrgId, membershipId.value, overrides);
    success.value = t('Permissions saved. They apply from the person’s next action.');
  } catch (err) {
    error.value = err;
  } finally {
    saving.value = false;
  }
}

onMounted(() => void load());
</script>

<template>
  <section class="page">
    <div class="page-head">
      <div>
        <h1>{{ t('Permissions of one person') }}</h1>
        <p v-if="member" class="muted">
          {{ member.name }} · {{ t(member.role_name) }} · {{ member.institute_name ?? t('Organization-wide') }}
        </p>
      </div>
      <RouterLink :to="{ name: 'staff' }" class="btn btn-secondary">{{ t('Back to staff') }}</RouterLink>
    </div>

    <div v-if="success" class="alert alert-success" role="status">{{ success }}</div>
    <FormAlert :error="error" />
    <p v-if="loading" class="muted">{{ t('Loading…') }}</p>

    <div v-else-if="member" class="card">
      <p v-if="isSelf" class="alert alert-warning">{{ t('You cannot change your own permissions.') }}</p>
      <p v-else-if="isAdmin" class="alert alert-warning">{{ t('Organization administrators have every permission. To limit one, give them another role instead.') }}</p>
      <p class="hint">{{ t('“As role” follows the role. “Allow” adds a permission for this person only; “Block” removes it even if the role has it.') }}</p>
      <div class="table-wrap">
        <table class="data-table" data-testid="override-table">
          <thead>
            <tr><th>{{ t('Permission') }}</th><th>{{ t('From role') }}</th><th>{{ t('For this person') }}</th><th>{{ t('Result') }}</th></tr>
          </thead>
          <tbody>
            <tr v-for="p in catalogue" :key="p.code">
              <td><code>{{ p.code }}</code><div class="muted small">{{ p.description }}</div></td>
              <td>{{ fromRole(p.code) ? t('Yes') : t('No') }}</td>
              <td>
                <select
                  v-model="choices[p.code]"
                  :aria-label="p.code"
                  :data-testid="`choice-${p.code}`"
                  :disabled="!editable"
                >
                  <option value="ROLE">{{ t('As role') }}</option>
                  <option value="GRANT" :disabled="!auth.canOrg(p.code as Permission)">{{ t('Allow') }}</option>
                  <option value="DENY">{{ t('Block') }}</option>
                </select>
              </td>
              <td><span class="badge" :class="effective(p.code) ? 'badge-active' : 'badge-inactive'">{{ effective(p.code) ? t('Allowed') : t('Not allowed') }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="editable" class="form-actions">
        <button type="button" class="btn btn-primary" data-testid="save-overrides" :disabled="saving" @click="save">
          {{ saving ? t('Saving…') : t('Save permissions') }}
        </button>
      </div>
    </div>
    <p v-else class="card">{{ t('This staff member was not found.') }}</p>
  </section>
</template>
