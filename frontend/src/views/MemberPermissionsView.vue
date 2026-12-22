<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Message from 'primevue/message';
import Select from 'primevue/select';
import Tag from 'primevue/tag';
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

const choiceOptions = computed(() => [
  { value: 'ROLE', label: t('As role') },
  { value: 'GRANT', label: t('Allow') },
  { value: 'DENY', label: t('Block') },
]);

function isGrantDisabled(permission: PermissionInfo): (option: { value: Choice }) => boolean {
  return (option) => option.value === 'GRANT' && !auth.canOrg(permission.code as Permission);
}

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
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('Permissions of one person') }}</h1>
        <p v-if="member" class="m-0 mt-1">
          {{ member.name }} · {{ t(member.role_name) }} · {{ member.institute_name ?? t('Organization-wide') }}
        </p>
      </div>
      <Button as="router-link" :to="{ name: 'staff' }" severity="secondary" :label="t('Back to staff')" />
    </div>

    <Message v-if="success" severity="success" :closable="false" role="status">{{ success }}</Message>
    <FormAlert :error="error" />
    <p v-if="loading" class="m-0">{{ t('Loading…') }}</p>

    <Card v-else-if="member">
      <template #content>
        <div class="flex flex-column gap-3">
          <Message v-if="isSelf" severity="warn" :closable="false">{{ t('You cannot change your own permissions.') }}</Message>
          <Message v-else-if="isAdmin" severity="warn" :closable="false">{{ t('Organization administrators have every permission. To limit one, give them another role instead.') }}</Message>
          <small>{{ t('“As role” follows the role. “Allow” adds a permission for this person only; “Block” removes it even if the role has it.') }}</small>
          <DataTable :value="catalogue" data-testid="override-table">
            <Column :header="t('Permission')">
              <template #body="{ data }">
                <code>{{ data.code }}</code>
                <div class="text-sm">{{ data.description }}</div>
              </template>
            </Column>
            <Column :header="t('From role')">
              <template #body="{ data }">{{ fromRole(data.code) ? t('Yes') : t('No') }}</template>
            </Column>
            <Column :header="t('For this person')">
              <template #body="{ data }">
                <Select
                  v-model="choices[data.code]"
                  :input-id="`choice-${data.code}`"
                  :data-testid="`choice-${data.code}`"
                  :aria-label="data.code"
                  :options="choiceOptions"
                  option-label="label"
                  option-value="value"
                  :option-disabled="isGrantDisabled(data)"
                  :disabled="!editable"
                />
              </template>
            </Column>
            <Column :header="t('Result')">
              <template #body="{ data }">
                <Tag :value="effective(data.code) ? t('Allowed') : t('Not allowed')" :severity="effective(data.code) ? 'success' : 'secondary'" />
              </template>
            </Column>
          </DataTable>
          <div v-if="editable" class="flex flex-wrap gap-2">
            <Button
              data-testid="save-overrides"
              :label="saving ? t('Saving…') : t('Save permissions')"
              :disabled="saving"
              @click="save"
            />
          </div>
        </div>
      </template>
    </Card>
    <Card v-else>
      <template #content>
        <p class="m-0">{{ t('This staff member was not found.') }}</p>
      </template>
    </Card>
  </section>
</template>
